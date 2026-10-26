import _traverse, { type Scope, type TraverseOptions } from '@babel/traverse';
import type {
  File,
  Node,
  Expression,
  CallExpression,
  ObjectExpression,
  RegExpLiteral,
} from '@babel/types';
import type { ExtractedZodSchema, ExtractedZodField } from './zod-extractor.js';
import type { ModuleGraph } from '../module-graph.js';

type TraverseFn = (parent: Node | Node[], opts?: TraverseOptions) => void;

const traverse: TraverseFn =
  typeof _traverse === 'function'
    ? (_traverse as unknown as TraverseFn)
    : ((_traverse as unknown as { default: TraverseFn }).default ?? (_traverse as unknown as TraverseFn));

interface MethodCall {
  name: string;
  args: Node[];
  line: number;
}

/**
 * Unwraps chained method calls on a Joi type expression (e.g. Joi.string().min(3).max(50).required().email()).
 */
function unwrapJoiCallChain(expr: Expression): { baseCall: CallExpression | null; methodChain: MethodCall[] } {
  let curr: Expression = expr;
  const methodChain: MethodCall[] = [];

  while (curr.type === 'CallExpression') {
    const call = curr as CallExpression;
    if (call.callee.type === 'MemberExpression') {
      if (call.callee.object.type === 'Identifier' && /^(z|zod)$/i.test(call.callee.object.name)) {
        return { baseCall: null, methodChain: [] };
      }
      const prop = call.callee.property;
      const propName = prop.type === 'Identifier' ? prop.name : prop.type === 'StringLiteral' ? prop.value : null;
      if (propName) {
        methodChain.unshift({
          name: propName,
          args: call.arguments,
          line: call.loc?.start.line ?? 1,
        });
        curr = call.callee.object as Expression;
        continue;
      }
    }
    break;
  }

  // Base call (e.g. Joi.string(), Joi.number(), Joi.object(), etc.)
  if (curr.type === 'CallExpression') {
    const call = curr as CallExpression;
    if (call.callee.type === 'MemberExpression') {
      const prop = call.callee.property;
      const propName = prop.type === 'Identifier' ? prop.name : prop.type === 'StringLiteral' ? prop.value : null;
      if (propName) {
        if (call.callee.object.type === 'Identifier' && /^(z|zod)$/i.test(call.callee.object.name)) {
          return { baseCall: null, methodChain: [] };
        }
        methodChain.unshift({
          name: propName,
          args: call.arguments,
          line: call.loc?.start.line ?? 1,
        });
        return { baseCall: call, methodChain };
      }
    }
  }

  return { baseCall: null, methodChain };
}

/**
 * Parses a single Joi field expression into its type, required status, and JSON Schema constraints.
 */
function parseJoiField(
  fieldName: string,
  fieldExpr: Expression,
  fallbackLine: number
): ExtractedZodField {
  const line = fieldExpr.loc?.start.line ?? fallbackLine;
  const { methodChain } = unwrapJoiCallChain(fieldExpr);

  if (methodChain.length === 0) {
    return {
      name: fieldName,
      type: 'unknown',
      required: false,
      schema: { 'x-unsupported-reason': 'empty-joi-chain' },
      line,
    };
  }

  const baseMethod = methodChain[0]?.name;
  let type = 'unknown';
  const schema: Record<string, unknown> = {};
  // In Joi, fields are optional by default unless .required() is called
  let required = false;
  let nullable = false;

  switch (baseMethod) {
    case 'string':
      type = 'string';
      schema.type = 'string';
      break;
    case 'number':
      type = 'number';
      schema.type = 'number';
      break;
    case 'boolean':
      type = 'boolean';
      schema.type = 'boolean';
      break;
    case 'array':
      type = 'array';
      schema.type = 'array';
      break;
    case 'object':
      type = 'object';
      schema.type = 'object';
      break;
    default:
      type = 'unknown';
      schema['x-unsupported-reason'] = `unsupported-joi-base-${baseMethod}`;
      break;
  }

  for (let i = 1; i < methodChain.length; i++) {
    const method = methodChain[i]!;
    switch (method.name) {
      case 'required':
        required = true;
        break;
      case 'optional':
        required = false;
        break;
      case 'min': {
        const firstArg = method.args[0];
        if (firstArg && firstArg.type === 'NumericLiteral') {
          if (type === 'string') schema.minLength = firstArg.value;
          else if (type === 'number') schema.minimum = firstArg.value;
          else if (type === 'array') schema.minItems = firstArg.value;
        }
        break;
      }
      case 'max': {
        const firstArg = method.args[0];
        if (firstArg && firstArg.type === 'NumericLiteral') {
          if (type === 'string') schema.maxLength = firstArg.value;
          else if (type === 'number') schema.maximum = firstArg.value;
          else if (type === 'array') schema.maxItems = firstArg.value;
        }
        break;
      }
      case 'email':
        if (type === 'string') {
          schema.format = 'email';
        }
        break;
      case 'pattern':
      case 'regex': {
        const firstArg = method.args[0];
        if (firstArg && firstArg.type === 'RegExpLiteral') {
          schema.pattern = (firstArg as RegExpLiteral).pattern;
        }
        break;
      }
      case 'valid':
      case 'allow': {
        const enumValues: unknown[] = [];
        let allowsNull = false;
        for (const arg of method.args) {
          if (arg.type === 'StringLiteral') enumValues.push(arg.value);
          else if (arg.type === 'NumericLiteral') enumValues.push(arg.value);
          else if (arg.type === 'BooleanLiteral') enumValues.push(arg.value);
          else if (arg.type === 'NullLiteral') allowsNull = true;
        }
        if (allowsNull) nullable = true;
        if (enumValues.length > 0) {
          schema.enum = enumValues;
        }
        break;
      }
      case 'default': {
        const firstArg = method.args[0];
        if (firstArg && firstArg.type === 'StringLiteral') schema.default = firstArg.value;
        else if (firstArg && firstArg.type === 'NumericLiteral') schema.default = firstArg.value;
        else if (firstArg && firstArg.type === 'BooleanLiteral') schema.default = firstArg.value;
        break;
      }
      case 'custom':
      case 'when':
        type = 'unknown';
        schema['x-unsupported-reason'] = `unsupported-joi-method-${method.name}`;
        break;
    }
  }

  return {
    name: fieldName,
    type,
    required,
    nullable,
    schema,
    line,
  };
}

/**
 * Parses a Joi.object({...}) expression into an ExtractedZodSchema.
 */
export function parseJoiObjectSchema(
  schemaExpr: Expression,
  schemaFilePath: string,
  target: 'body' | 'query' | 'path' = 'body'
): ExtractedZodSchema | null {
  const { methodChain } = unwrapJoiCallChain(schemaExpr);
  const baseCall = methodChain[0];
  if (!baseCall || baseCall.name !== 'object') {
    return null;
  }

  const objArg = baseCall.args[0];
  if (!objArg || objArg.type !== 'ObjectExpression') {
    return null;
  }

  const fields: ExtractedZodField[] = [];
  const properties: Record<string, unknown> = {};
  const requiredFields: string[] = [];

  for (const prop of (objArg as ObjectExpression).properties) {
    if (prop.type === 'ObjectProperty') {
      const fieldName =
        prop.key.type === 'Identifier'
          ? prop.key.name
          : prop.key.type === 'StringLiteral'
            ? prop.key.value
            : null;
      if (fieldName && prop.value) {
        const parsed = parseJoiField(
          fieldName,
          prop.value as Expression,
          prop.loc?.start.line ?? 1
        );
        fields.push(parsed);
        properties[fieldName] = parsed.schema;
        if (parsed.required) {
          requiredFields.push(fieldName);
        }
      }
    }
  }

  const objectSchema: Record<string, unknown> = {
    type: 'object',
    properties,
    ...(requiredFields.length > 0 ? { required: requiredFields } : {}),
  };

  return {
    target,
    fields,
    objectSchema,
    schemaFilePath,
    schemaLine: schemaExpr.loc?.start.line ?? 1,
  };
}

/**
 * Resolves an identifier to its Joi schema expression if defined locally or in imported files.
 */
export function resolveJoiSchemaIdentifier(
  varName: string,
  scope: Scope,
  currentAst: File,
  relFile: string,
  filePathForProvenance: string,
  moduleGraph?: ModuleGraph,
  astCache?: Map<string, { ast: File; code?: string }>
): { schemaExpr: Expression; schemaFilePath: string } | null {
  const binding = scope.getBinding(varName);
  if (binding) {
    if (binding.path.isVariableDeclarator()) {
      const init = binding.path.node.init;
      if (init) {
        return { schemaExpr: init as Expression, schemaFilePath: filePathForProvenance };
      }
    }
  }

  let localDecl: Expression | null = null;
  traverse(currentAst, {
    VariableDeclarator(p) {
      if (p.node.id.type === 'Identifier' && p.node.id.name === varName && p.node.init) {
        localDecl = p.node.init as Expression;
        p.stop();
      }
    },
  });

  if (localDecl) {
    return { schemaExpr: localDecl, schemaFilePath: filePathForProvenance };
  }

  if (moduleGraph && astCache) {
    const node =
      moduleGraph.nodes.get(relFile) ??
      Array.from(moduleGraph.nodes.entries()).find(
        ([k]) => relFile.endsWith(k) || k.endsWith(relFile)
      )?.[1];
    if (node) {
      const imp = node.imports.find((i) => i.localName === varName);
      if (imp && imp.sourcePath) {
        const cached =
          astCache.get(imp.sourcePath) ??
          Array.from(astCache.entries()).find(
            ([k]) => k.endsWith(imp.sourcePath!) || imp.sourcePath!.endsWith(k)
          )?.[1];
        if (cached?.ast) {
          let exportedExpr: Expression | null = null;
          traverse(cached.ast, {
            ExportNamedDeclaration(expPath) {
              if (expPath.node.declaration?.type === 'VariableDeclaration') {
                for (const decl of expPath.node.declaration.declarations) {
                  if (
                    decl.id.type === 'Identifier' &&
                    decl.id.name === (imp.importedName === '*' ? varName : imp.importedName) &&
                    decl.init
                  ) {
                    exportedExpr = decl.init as Expression;
                    expPath.stop();
                  }
                }
              }
            },
            VariableDeclarator(decPath) {
              if (
                decPath.node.id.type === 'Identifier' &&
                decPath.node.id.name === (imp.importedName === '*' ? varName : imp.importedName) &&
                decPath.node.init
              ) {
                exportedExpr = decPath.node.init as Expression;
                decPath.stop();
              }
            },
          });
          if (exportedExpr) {
            return { schemaExpr: exportedExpr, schemaFilePath: imp.sourcePath };
          }
        }
      }
    }
  }

  return null;
}

/**
 * Extracts Joi schemas from a handler function body (e.g. schema.validate(req.body) or schema.validateAsync(req.body)).
 */
export function extractJoiSchemasFromHandler(
  fnNode: Node,
  fnAst: File,
  scope: Scope,
  relFile: string,
  filePathForProvenance: string,
  moduleGraph?: ModuleGraph,
  astCache?: Map<string, { ast: File; code?: string }>
): ExtractedZodSchema[] {
  const extracted: ExtractedZodSchema[] = [];

  traverse(fnNode, {
    CallExpression(callPath) {
      const node = callPath.node;
      if (node.callee.type === 'MemberExpression') {
        const method =
          node.callee.property.type === 'Identifier' ? node.callee.property.name : null;
        if (method === 'validate' || method === 'validateAsync') {
          const firstArg = node.arguments[0];
          // Check if validating req.body, req.query, or req.params
          let target: 'body' | 'query' | 'path' | null = null;
          if (firstArg && firstArg.type === 'MemberExpression') {
            const prop =
              firstArg.property.type === 'Identifier' ? firstArg.property.name : null;
            if (prop === 'body') target = 'body';
            else if (prop === 'query') target = 'query';
            else if (prop === 'params') target = 'path';
          }

          if (target) {
            const schemaObj = node.callee.object;
            if (schemaObj.type === 'Identifier') {
              const resolved = resolveJoiSchemaIdentifier(
                schemaObj.name,
                scope,
                fnAst,
                relFile,
                filePathForProvenance,
                moduleGraph,
                astCache
              );
              if (resolved) {
                const parsed = parseJoiObjectSchema(resolved.schemaExpr, resolved.schemaFilePath, target);
                if (parsed) extracted.push(parsed);
              }
            } else if (schemaObj.type === 'CallExpression') {
              const parsed = parseJoiObjectSchema(schemaObj as Expression, filePathForProvenance, target);
              if (parsed) extracted.push(parsed);
            }
          }
        }
      }
    },
    noScope: true,
  });

  return extracted;
}

/**
 * Extracts Joi schemas from route-level middleware calls (e.g. validate(schema) or celebrate({ body: schema })).
 */
export function extractJoiSchemasFromMiddlewareCall(
  mwNode: Node,
  scope: Scope,
  ast: File,
  relFile: string,
  filePathForProvenance: string,
  moduleGraph?: ModuleGraph,
  astCache?: Map<string, { ast: File; code?: string }>
): ExtractedZodSchema[] {
  const extracted: ExtractedZodSchema[] = [];

  if (mwNode.type === 'CallExpression') {
    const call = mwNode as CallExpression;
    const firstArg = call.arguments[0];
    if (!firstArg) return extracted;

    const callee = call.callee;
    const fnName =
      callee.type === 'Identifier'
        ? callee.name
        : callee.type === 'MemberExpression' && callee.property.type === 'Identifier'
          ? callee.property.name
          : null;

    const isValidator =
      fnName &&
      /^(validate|validateBody|validateQuery|validateParams|validator|celebrate)$/i.test(fnName);

    if (isValidator) {
      let defaultTarget: 'body' | 'query' | 'path' = 'body';
      if (/query/i.test(fnName)) defaultTarget = 'query';
      if (/params/i.test(fnName)) defaultTarget = 'path';

      if (firstArg.type === 'Identifier') {
        const resolved = resolveJoiSchemaIdentifier(
          firstArg.name,
          scope,
          ast,
          relFile,
          filePathForProvenance,
          moduleGraph,
          astCache
        );
        if (resolved) {
          const parsed = parseJoiObjectSchema(resolved.schemaExpr, resolved.schemaFilePath, defaultTarget);
          if (parsed) {
            extracted.push(parsed);
            return extracted;
          }
        }
      }

      if (firstArg.type === 'CallExpression') {
        const parsed = parseJoiObjectSchema(firstArg as Expression, filePathForProvenance, defaultTarget);
        if (parsed) {
          extracted.push(parsed);
          return extracted;
        }
      }

      // Schema map object: celebrate({ body: userSchema, query: querySchema })
      if (firstArg.type === 'ObjectExpression') {
        for (const prop of firstArg.properties) {
          if (prop.type === 'ObjectProperty') {
            const locKey =
              prop.key.type === 'Identifier'
                ? prop.key.name
                : prop.key.type === 'StringLiteral'
                  ? prop.key.value
                  : null;

            let targetLoc: 'body' | 'query' | 'path' | null = null;
            if (locKey === 'body') targetLoc = 'body';
            if (locKey === 'query') targetLoc = 'query';
            if (locKey === 'params') targetLoc = 'path';

            if (targetLoc && prop.value) {
              if (prop.value.type === 'CallExpression') {
                const parsed = parseJoiObjectSchema(prop.value as Expression, filePathForProvenance, targetLoc);
                if (parsed) extracted.push(parsed);
              } else if (prop.value.type === 'Identifier') {
                const resolved = resolveJoiSchemaIdentifier(
                  prop.value.name,
                  scope,
                  ast,
                  relFile,
                  filePathForProvenance,
                  moduleGraph,
                  astCache
                );
                if (resolved) {
                  const parsed = parseJoiObjectSchema(resolved.schemaExpr, resolved.schemaFilePath, targetLoc);
                  if (parsed) extracted.push(parsed);
                }
              }
            }
          }
        }
      }
    }
  }

  return extracted;
}
