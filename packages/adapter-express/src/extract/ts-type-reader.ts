import _traverse, { type Scope, type TraverseOptions } from '@babel/traverse';
import type {
  File,
  Node,
  TSType,
  TSPropertySignature,
  TSInterfaceDeclaration,
  TSTypeAliasDeclaration,
  TSEnumDeclaration,
} from '@babel/types';
import {
  createDiagnostic,
  type Diagnostic,
  type ParamDefinition,
  type RequestBodyDefinition,
} from '@mantis/core';
import type { ModuleGraph } from '../module-graph.js';
import { parseFile } from '../parser.js';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

type TraverseFn = (parent: Node | Node[], opts?: TraverseOptions) => void;

const traverse: TraverseFn =
  typeof _traverse === 'function'
    ? (_traverse as unknown as TraverseFn)
    : ((_traverse as unknown as { default: TraverseFn }).default ?? (_traverse as unknown as TraverseFn));

export interface DeclaredProperty {
  name: string;
  optional: boolean;
  type: string;
  schema?: Record<string, unknown>;
  filePath: string;
  line: number;
  isCast?: boolean;
}

export interface ExtractedDeclaredTypes {
  params: DeclaredProperty[];
  query: DeclaredProperty[];
  body: DeclaredProperty[];
  diagnostics: Diagnostic[];
}

/**
 * Resolves a TS type annotation node to its basic type string and schema representation.
 */
function resolveTypeAnnotation(
  typeNode: TSType | Node | undefined,
  currentAst: File,
  currentFilePath: string,
  diagnostics: Diagnostic[],
  depth = 0,
  moduleGraph?: ModuleGraph,
  astCache?: Map<string, { ast: File; code?: string }>,
  projectRoot?: string
): { type: string; schema?: Record<string, unknown>; isComplex?: boolean } {
  if (!typeNode || depth > 10) {
    return { type: 'unknown' };
  }

  // Primitive keyword types
  if (typeNode.type === 'TSStringKeyword') return { type: 'string', schema: { type: 'string' } };
  if (typeNode.type === 'TSNumberKeyword') return { type: 'number', schema: { type: 'number' } };
  if (typeNode.type === 'TSBooleanKeyword') return { type: 'boolean', schema: { type: 'boolean' } };
  if (typeNode.type === 'TSNullKeyword') return { type: 'null' };
  if (typeNode.type === 'TSUndefinedKeyword') return { type: 'undefined' };
  if (typeNode.type === 'TSAnyKeyword' || typeNode.type === 'TSUnknownKeyword') return { type: 'unknown' };

  // Literal types: 'admin' or 42
  if (typeNode.type === 'TSLiteralType') {
    const literal = (typeNode as unknown as { literal: { type: string; value: unknown } }).literal;
    if (literal.type === 'StringLiteral') {
      return { type: 'string', schema: { type: 'string', enum: [literal.value as string] } };
    }
    if (literal.type === 'NumericLiteral') {
      return { type: 'number', schema: { type: 'number', enum: [literal.value as number] } };
    }
    if (literal.type === 'BooleanLiteral') {
      return { type: 'boolean', schema: { type: 'boolean', enum: [literal.value as boolean] } };
    }
  }

  // Array types: string[] or Array<string>
  if (typeNode.type === 'TSArrayType') {
    const elem = resolveTypeAnnotation(
      (typeNode as unknown as { elementType: Node }).elementType,
      currentAst,
      currentFilePath,
      diagnostics,
      depth + 1,
      moduleGraph,
      astCache,
      projectRoot
    );
    return {
      type: 'array',
      schema: {
        type: 'array',
        items: elem.schema ?? { type: elem.type },
      },
    };
  }

  // Union types: 'admin' | 'user' | 'guest'
  if (typeNode.type === 'TSUnionType') {
    const unionTypes = (typeNode as unknown as { types: Node[] }).types;
    const stringLiterals: string[] = [];
    const numberLiterals: number[] = [];
    let hasOther = false;

    for (const t of unionTypes) {
      if (t.type === 'TSLiteralType') {
        const lit = (t as unknown as { literal: { type: string; value: unknown } }).literal;
        if (lit.type === 'StringLiteral') stringLiterals.push(lit.value as string);
        else if (lit.type === 'NumericLiteral') numberLiterals.push(lit.value as number);
        else hasOther = true;
      } else {
        hasOther = true;
      }
    }

    if (!hasOther && stringLiterals.length > 0 && numberLiterals.length === 0) {
      return {
        type: 'string',
        schema: { type: 'string', enum: stringLiterals },
      };
    }
    if (!hasOther && numberLiterals.length > 0 && stringLiterals.length === 0) {
      return {
        type: 'number',
        schema: { type: 'number', enum: numberLiterals },
      };
    }
    return { type: 'unknown' };
  }

  // Complex unsupported constructs: conditional types, mapped types
  if (typeNode.type === 'TSConditionalType' || typeNode.type === 'TSMappedType') {
    diagnostics.push(
      createDiagnostic(
        'MT-T002',
        {
          typeName: typeNode.type,
          reason: `Advanced TypeScript construct "${typeNode.type}" is not statically evaluated without a type checker`,
        },
        {
          file: currentFilePath,
          line: (typeNode as unknown as { loc?: { start: { line: number } } }).loc?.start.line ?? 1,
        }
      )
    );
    return { type: 'unknown', isComplex: true };
  }

  // Type Reference: e.g. UserRole enum or UserStatus type alias
  if (typeNode.type === 'TSTypeReference') {
    const typeNameNode = (typeNode as unknown as { typeName?: Node }).typeName;
    const typeName = typeNameNode?.type === 'Identifier' ? typeNameNode.name : null;
    if (typeName) {
      let targetDecl = findTypeDeclarationInAst(currentAst, typeName);
      let targetAst = currentAst;
      let targetFilePath = currentFilePath;

      if (!targetDecl && moduleGraph) {
        const node =
          moduleGraph.nodes.get(currentFilePath) ??
          Array.from(moduleGraph.nodes.entries()).find(
            ([k]) => currentFilePath.endsWith(k) || k.endsWith(currentFilePath)
          )?.[1];
        const imp = node?.imports.find((i) => i.localName === typeName);
        const srcPath = imp?.sourcePath;
        if (srcPath) {
          let externalAst =
            astCache?.get(srcPath)?.ast ??
            Array.from(astCache?.entries() ?? []).find(
              ([k]) => k.endsWith(srcPath) || srcPath.endsWith(k)
            )?.[1]?.ast;

          if (!externalAst) {
            const candidatePaths = [
              srcPath,
              path.resolve(srcPath),
              ...(projectRoot ? [path.resolve(projectRoot, srcPath)] : []),
              ...(currentFilePath
                ? [path.resolve(path.dirname(currentFilePath), path.basename(srcPath))]
                : []),
            ];
            for (const cand of candidatePaths) {
              if (existsSync(cand)) {
                try {
                  const raw = readFileSync(cand, 'utf8');
                  const parsed = parseFile(raw, cand);
                  if (parsed.ast) {
                    externalAst = parsed.ast;
                    astCache?.set(srcPath, { ast: externalAst, code: raw });
                    break;
                  }
                } catch {
                  // Ignore filesystem or parse errors
                }
              }
            }
          }
          if (externalAst) {
            targetDecl = findTypeDeclarationInAst(
              externalAst,
              imp.importedName === '*' ? typeName : imp.importedName
            );
            targetAst = externalAst;
            targetFilePath = srcPath;
          }
        }
      }

      if (targetDecl?.type === 'TSEnumDeclaration') {
        const enumValues: (string | number)[] = [];
        for (const m of targetDecl.members) {
          if (m.initializer) {
            if (m.initializer.type === 'StringLiteral') enumValues.push(m.initializer.value);
            else if (m.initializer.type === 'NumericLiteral') enumValues.push(m.initializer.value);
          } else {
            enumValues.push(m.id.type === 'Identifier' ? m.id.name : String(enumValues.length));
          }
        }
        const isNum = typeof enumValues[0] === 'number';
        return {
          type: isNum ? 'number' : 'string',
          schema: {
            type: isNum ? 'number' : 'string',
            enum: enumValues,
          },
        };
      }

      if (targetDecl?.type === 'TSTypeAliasDeclaration') {
        return resolveTypeAnnotation(
          targetDecl.typeAnnotation,
          targetAst,
          targetFilePath,
          diagnostics,
          depth + 1,
          moduleGraph,
          astCache,
          projectRoot
        );
      }
    }
  }

  return { type: 'unknown' };
}

/**
 * Searches an AST for a declaration named `typeName` (interface, type alias, or enum).
 */
function findTypeDeclarationInAst(
  ast: File,
  typeName: string
): TSInterfaceDeclaration | TSTypeAliasDeclaration | TSEnumDeclaration | null {
  let found: TSInterfaceDeclaration | TSTypeAliasDeclaration | TSEnumDeclaration | null = null;

  traverse(ast, {
    TSInterfaceDeclaration(path) {
      if (path.node.id.name === typeName) {
        found = path.node;
        path.stop();
      }
    },
    TSTypeAliasDeclaration(path) {
      if (path.node.id.name === typeName) {
        found = path.node;
        path.stop();
      }
    },
    TSEnumDeclaration(path) {
      if (path.node.id.name === typeName) {
        found = path.node;
        path.stop();
      }
    },
  });

  return found;
}

/**
 * Recursively resolves a type (type literal, interface, type alias, enum, or utility type)
 * into a list of declared properties.
 */
function resolvePropertiesFromTypeNode(
  typeNode: Node | undefined,
  currentAst: File,
  currentFilePath: string,
  projectRoot: string | undefined,
  moduleGraph: ModuleGraph | undefined,
  astCache: Map<string, { ast: File; code?: string }> | undefined,
  diagnostics: Diagnostic[],
  visited = new Set<string>()
): DeclaredProperty[] {
  if (!typeNode) return [];

  // 1. TSTypeLiteral: { id: string; name?: string }
  if (typeNode.type === 'TSTypeLiteral') {
    const props: DeclaredProperty[] = [];
    for (const member of (typeNode as unknown as { members: Node[] }).members) {
      if (member.type === 'TSPropertySignature') {
        const propSig = member as TSPropertySignature;
        const key = propSig.key;
        const name = key.type === 'Identifier' ? key.name : key.type === 'StringLiteral' ? key.value : null;
        if (name) {
          const optional = Boolean(propSig.optional);
          const typeAnn = propSig.typeAnnotation?.typeAnnotation;
          const { type, schema } = resolveTypeAnnotation(
            typeAnn,
            currentAst,
            currentFilePath,
            diagnostics,
            0,
            moduleGraph,
            astCache,
            projectRoot
          );
          props.push({
            name,
            optional,
            type,
            schema,
            filePath: currentFilePath,
            line: propSig.loc?.start.line ?? 1,
          });
        }
      }
    }
    return props;
  }

  // 2. TSTypeReference: MyType, Partial<T>, Pick<T, K>, Omit<T, K>
  if (typeNode.type === 'TSTypeReference') {
    const typeNameNode = (typeNode as unknown as { typeName?: Node }).typeName;
    const typeName = typeNameNode?.type === 'Identifier' ? typeNameNode.name : null;
    if (!typeName) return [];

    const typeParams = (typeNode as unknown as { typeParameters?: { params: Node[] } }).typeParameters?.params;

    // Built-in Utility Type: Partial<T>
    if (typeName === 'Partial' && typeParams && typeParams[0]) {
      const baseProps = resolvePropertiesFromTypeNode(
        typeParams[0],
        currentAst,
        currentFilePath,
        projectRoot,
        moduleGraph,
        astCache,
        diagnostics,
        visited
      );
      return baseProps.map((p) => ({ ...p, optional: true }));
    }

    // Built-in Utility Type: Pick<T, K>
    if (typeName === 'Pick' && typeParams && typeParams[0] && typeParams[1]) {
      const baseProps = resolvePropertiesFromTypeNode(
        typeParams[0],
        currentAst,
        currentFilePath,
        projectRoot,
        moduleGraph,
        astCache,
        diagnostics,
        visited
      );
      const pickedNames = extractStringLiteralKeys(typeParams[1]);
      return baseProps.filter((p) => pickedNames.has(p.name));
    }

    // Built-in Utility Type: Omit<T, K>
    if (typeName === 'Omit' && typeParams && typeParams[0] && typeParams[1]) {
      const baseProps = resolvePropertiesFromTypeNode(
        typeParams[0],
        currentAst,
        currentFilePath,
        projectRoot,
        moduleGraph,
        astCache,
        diagnostics,
        visited
      );
      const omittedNames = extractStringLiteralKeys(typeParams[1]);
      return baseProps.filter((p) => !omittedNames.has(p.name));
    }

    // User-defined type or interface reference
    const visitKey = `${currentFilePath}:${typeName}`;
    if (visited.has(visitKey)) return [];
    visited.add(visitKey);

    // First search in currentAst
    let targetDecl = findTypeDeclarationInAst(currentAst, typeName);
    let targetAst = currentAst;
    let targetFilePath = currentFilePath;

    // If not found in currentAst, search moduleGraph imports
    if (!targetDecl && moduleGraph) {
      const node =
        moduleGraph.nodes.get(currentFilePath) ??
        Array.from(moduleGraph.nodes.entries()).find(
          ([k]) => currentFilePath.endsWith(k) || k.endsWith(currentFilePath)
        )?.[1];
      const imp = node?.imports.find((i) => i.localName === typeName);
      const srcPath = imp?.sourcePath;
      if (srcPath) {
        let externalAst =
          astCache?.get(srcPath)?.ast ??
          Array.from(astCache?.entries() ?? []).find(
            ([k]) => k.endsWith(srcPath) || srcPath.endsWith(k)
          )?.[1]?.ast;

        if (!externalAst) {
          const candidatePaths = [
            srcPath,
            path.resolve(srcPath),
            ...(projectRoot ? [path.resolve(projectRoot, srcPath)] : []),
            ...(currentFilePath
              ? [path.resolve(path.dirname(currentFilePath), path.basename(srcPath))]
              : []),
          ];
          for (const cand of candidatePaths) {
            if (existsSync(cand)) {
              try {
                const raw = readFileSync(cand, 'utf8');
                const parsed = parseFile(raw, cand);
                if (parsed.ast) {
                  externalAst = parsed.ast;
                  astCache?.set(srcPath, { ast: externalAst, code: raw });
                  break;
                }
              } catch {
                // Ignore read error
              }
            }
          }
        }
        if (externalAst) {
          targetDecl = findTypeDeclarationInAst(
            externalAst,
            imp.importedName === '*' ? typeName : imp.importedName
          );
          targetAst = externalAst;
          targetFilePath = srcPath;
        }
      }
    }

    if (!targetDecl) {
      return [];
    }

    // TSInterfaceDeclaration
    if (targetDecl.type === 'TSInterfaceDeclaration') {
      const props: DeclaredProperty[] = [];

      // Handle extends if any
      if (targetDecl.extends) {
        for (const ext of targetDecl.extends) {
          const extProps = resolvePropertiesFromTypeNode(
            ext.expression as Node,
            targetAst,
            targetFilePath,
            projectRoot,
            moduleGraph,
            astCache,
            diagnostics,
            visited
          );
          props.push(...extProps);
        }
      }

      for (const member of targetDecl.body.body) {
        if (member.type === 'TSPropertySignature') {
          const key = member.key;
          const name = key.type === 'Identifier' ? key.name : key.type === 'StringLiteral' ? key.value : null;
          if (name) {
            const optional = Boolean(member.optional);
            const { type, schema } = resolveTypeAnnotation(
              member.typeAnnotation?.typeAnnotation,
              targetAst,
              targetFilePath,
              diagnostics,
              0,
              moduleGraph,
              astCache,
              projectRoot
            );
            props.push({
              name,
              optional,
              type,
              schema,
              filePath: targetFilePath,
              line: member.loc?.start.line ?? targetDecl.loc?.start.line ?? 1,
            });
          }
        }
      }
      return props;
    }

    // TSTypeAliasDeclaration
    if (targetDecl.type === 'TSTypeAliasDeclaration') {
      return resolvePropertiesFromTypeNode(
        targetDecl.typeAnnotation,
        targetAst,
        targetFilePath,
        projectRoot,
        moduleGraph,
        astCache,
        diagnostics,
        visited
      );
    }

    // TSEnumDeclaration
    if (targetDecl.type === 'TSEnumDeclaration') {
      const enumValues: (string | number)[] = [];
      for (const m of targetDecl.members) {
        if (m.initializer) {
          if (m.initializer.type === 'StringLiteral') enumValues.push(m.initializer.value);
          else if (m.initializer.type === 'NumericLiteral') enumValues.push(m.initializer.value);
        } else {
          // Uninitialized enum member has identifier name as string or default number
          enumValues.push(m.id.type === 'Identifier' ? m.id.name : String(enumValues.length));
        }
      }
      return [
        {
          name: typeName,
          optional: false,
          type: typeof enumValues[0] === 'number' ? 'number' : 'string',
          schema: {
            type: typeof enumValues[0] === 'number' ? 'number' : 'string',
            enum: enumValues,
          },
          filePath: targetFilePath,
          line: targetDecl.loc?.start.line ?? 1,
        },
      ];
    }
  }

  return [];
}

function extractStringLiteralKeys(node: Node): Set<string> {
  const keys = new Set<string>();
  if (node.type === 'TSLiteralType') {
    const lit = (node as unknown as { literal: { type: string; value: string } }).literal;
    if (lit.type === 'StringLiteral') keys.add(lit.value);
  } else if (node.type === 'TSUnionType') {
    for (const sub of (node as unknown as { types: Node[] }).types) {
      if (sub.type === 'TSLiteralType') {
        const lit = (sub as unknown as { literal: { type: string; value: string } }).literal;
        if (lit.type === 'StringLiteral') keys.add(lit.value);
      }
    }
  }
  return keys;
}

export function extractDeclaredTypesFromHandler(
  fnNode: Node,
  fnAst: File,
  _scope: Scope,
  _handlerFile: string,
  handlerFilePathForProvenance: string,
  moduleGraph?: ModuleGraph,
  astCache?: Map<string, { ast: File; code?: string }>,
  projectRoot?: string
): ExtractedDeclaredTypes {
  const result: ExtractedDeclaredTypes = {
    params: [],
    query: [],
    body: [],
    diagnostics: [],
  };

  const fnParams =
    fnNode.type === 'FunctionDeclaration' ||
    fnNode.type === 'FunctionExpression' ||
    fnNode.type === 'ArrowFunctionExpression'
      ? fnNode.params
      : [];

  const firstParam = fnParams[0];
  let foundGeneric = false;

  // 1. Check req parameter type annotation: req: Request<P, ResBody, ReqBody, ReqQuery>
  if (firstParam && (firstParam as unknown as { typeAnnotation?: { typeAnnotation?: Node } }).typeAnnotation?.typeAnnotation) {
    const typeAnn = (firstParam as unknown as { typeAnnotation: { typeAnnotation: Node } }).typeAnnotation.typeAnnotation;
    if (typeAnn.type === 'TSTypeReference') {
      const typeNameNode = typeAnn.typeName;
      const typeName = typeNameNode?.type === 'Identifier' ? typeNameNode.name : null;
      if (typeName === 'Request' || typeName === 'RequestHandler') {
        const typeArgs = typeAnn.typeParameters?.params as Node[] | undefined;
        if (typeArgs && typeArgs.length > 0) {
          foundGeneric = true;
          // Index 0: P (path params)
          if (typeArgs[0]) {
            result.params = resolvePropertiesFromTypeNode(
              typeArgs[0],
              fnAst,
              handlerFilePathForProvenance,
              projectRoot,
              moduleGraph,
              astCache,
              result.diagnostics
            );
          }
          // Index 2: ReqBody
          if (typeArgs[2]) {
            result.body = resolvePropertiesFromTypeNode(
              typeArgs[2],
              fnAst,
              handlerFilePathForProvenance,
              projectRoot,
              moduleGraph,
              astCache,
              result.diagnostics
            );
          }
          // Index 3: ReqQuery
          if (typeArgs[3]) {
            result.query = resolvePropertiesFromTypeNode(
              typeArgs[3],
              fnAst,
              handlerFilePathForProvenance,
              projectRoot,
              moduleGraph,
              astCache,
              result.diagnostics
            );
          }
        }
      }
    }
  }

  // 2. Check type casts inside handler: const body = req.body as CreateUserBody
  if (!foundGeneric) {
    traverse(fnAst, {
      Function(fPath) {
        if (fPath.node !== fnNode) return;

        fPath.traverse({
          TSAsExpression(asPath) {
            const expr = asPath.node.expression;
            if (expr.type === 'MemberExpression') {
              const prop = expr.property;
              const propName = prop.type === 'Identifier' ? prop.name : null;
              if (propName === 'body') {
                const castProps = resolvePropertiesFromTypeNode(
                  asPath.node.typeAnnotation,
                  fnAst,
                  handlerFilePathForProvenance,
                  projectRoot,
                  moduleGraph,
                  astCache,
                  result.diagnostics
                );
                result.body = castProps.map((p) => ({ ...p, isCast: true }));
              }
            }
          },
        });
      },
    });
  }

  return result;
}

/**
 * Merges declared types with inferred parameters.
 * - Declared types take precedence.
 * - Differences produce MT-T001 diagnostics.
 */
export function mergeDeclaredTypesIntoParams(
  inferredParams: ParamDefinition[],
  declaredTypes: ExtractedDeclaredTypes,
  handlerFilePath: string
): { params: ParamDefinition[]; requestBody?: RequestBodyDefinition; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [...declaredTypes.diagnostics];
  const resultParams: ParamDefinition[] = [];
  const processedDeclared = new Set<string>();

  const declaredMap = new Map<string, DeclaredProperty>();
  for (const p of declaredTypes.params) declaredMap.set(`path:${p.name}`, p);
  for (const q of declaredTypes.query) declaredMap.set(`query:${q.name}`, q);
  for (const b of declaredTypes.body) declaredMap.set(`body:${b.name}`, b);

  for (const inf of inferredParams) {
    const key = `${inf.in}:${inf.name}`;
    const decl = declaredMap.get(key);

    if (decl) {
      processedDeclared.add(key);
      resultParams.push({
        ...inf,
        type: decl.type !== 'unknown' ? decl.type : inf.type,
        required: !decl.optional,
        schema: decl.schema ?? inf.schema,
        provenance: {
          kind: 'declared',
          filePath: decl.filePath,
          line: decl.line,
        },
      });
    } else {
      // Inferred parameter is not in declared type!
      // If there is any declared type for this target ('body', 'query', 'path'), emit MT-T001
      const hasAnyDeclaredForTarget =
        (inf.in === 'body' && declaredTypes.body.length > 0) ||
        (inf.in === 'query' && declaredTypes.query.length > 0) ||
        (inf.in === 'path' && declaredTypes.params.length > 0);

      if (hasAnyDeclaredForTarget) {
        diagnostics.push(
          createDiagnostic(
            'MT-T001',
            {
              fieldName: inf.name,
              reason: `Field "${inf.name}" accessed in handler code is not declared in the TypeScript type for ${inf.in}`,
            },
            {
              file: handlerFilePath,
              line: inf.provenance?.line ?? 1,
            }
          )
        );
      }
      resultParams.push(inf);
    }
  }

  // Add any declared properties that were not accessed in handler code
  for (const [key, decl] of declaredMap.entries()) {
    if (!processedDeclared.has(key)) {
      const [targetLoc, name] = key.split(':');
      resultParams.push({
        name,
        in: targetLoc as 'path' | 'query' | 'header' | 'body',
        required: !decl.optional,
        type: decl.type,
        schema: decl.schema,
        provenance: {
          kind: 'declared',
          filePath: decl.filePath,
          line: decl.line,
        },
      });
    }
  }

  // Build RequestBodyDefinition if declared body properties exist
  let requestBody: RequestBodyDefinition | undefined;
  if (declaredTypes.body.length > 0) {
    const properties: Record<string, unknown> = {};
    const requiredKeys: string[] = [];

    for (const b of declaredTypes.body) {
      properties[b.name] = b.schema ?? { type: b.type };
      if (!b.optional) {
        requiredKeys.push(b.name);
      }
    }

    requestBody = {
      contentType: 'application/json',
      required: requiredKeys.length > 0,
      schema: {
        type: 'object',
        properties,
        ...(requiredKeys.length > 0 ? { required: requiredKeys } : {}),
      },
      provenance: {
        kind: 'declared',
        filePath: declaredTypes.body[0]?.filePath ?? handlerFilePath,
        line: declaredTypes.body[0]?.line ?? 1,
      },
    };
  }

  return { params: resultParams, requestBody, diagnostics };
}
