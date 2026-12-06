import { parseSource, type SyntaxNode } from '@mantis/parser-wasm';
import type { HttpMethod } from '@mantis/core';
import type { GoCall, GoField, GoFile, GoFunc, GoParam, GoReceiver, GoStruct, GoVarAssignment } from './types.js';

export function sortByPosition<T extends { line: number; column?: number }>(items: T[]): T[] {
  return items.sort((a, b) => a.line - b.line || (a.column ?? 0) - (b.column ?? 0));
}

export function parseStructTags(rawTag?: string): Map<string, string> {
  const tags = new Map<string, string>();
  if (!rawTag) return tags;
  // Clean backticks or quotes if raw string literal
  const clean = rawTag.startsWith('`') && rawTag.endsWith('`')
    ? rawTag.slice(1, -1)
    : rawTag.startsWith('"') && rawTag.endsWith('"')
      ? rawTag.slice(1, -1)
      : rawTag;

  const matches = clean.matchAll(/([A-Za-z0-9_]+):"([^"]*)"/g);
  for (const match of matches) {
    tags.set(match[1]!, match[2]!);
  }
  return tags;
}

export function extractMethodChecks(bodyText: string): HttpMethod[] {
  const found = new Set<HttpMethod>();

  // Check switch r.Method { case http.MethodPost: ... case "GET": ... }
  // Check if r.Method == http.MethodPost or if r.Method != http.MethodPost
  const methodConsts: Record<string, HttpMethod> = {
    MethodGet: 'GET',
    MethodPost: 'POST',
    MethodPut: 'PUT',
    MethodPatch: 'PATCH',
    MethodDelete: 'DELETE',
    MethodOptions: 'OPTIONS',
    MethodHead: 'HEAD',
  };

  const constRegex = /http\.Method(Get|Post|Put|Patch|Delete|Options|Head)\b/g;
  for (const m of bodyText.matchAll(constRegex)) {
    const key = `Method${m[1]}`;
    if (methodConsts[key]) found.add(methodConsts[key]);
  }

  const stringRegex = /r\.Method\s*(?:==|!=)\s*"(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)"/g;
  for (const m of bodyText.matchAll(stringRegex)) {
    found.add(m[1] as HttpMethod);
  }

  return [...found];
}

function parseReceiver(receiverNode?: SyntaxNode): GoReceiver | undefined {
  if (!receiverNode) return undefined;
  const paramDecls = receiverNode.descendantsOfType('parameter_declaration');
  if (paramDecls.length === 0) return undefined;
  const decl = paramDecls[0]!;
  const nameNode = decl.childByFieldName('name') || decl.descendantsOfType('identifier')[0];
  const typeNode = decl.childByFieldName('type');
  const varName = nameNode?.text ?? '';

  let typeName = '';
  let isPointer = false;

  if (typeNode) {
    if (typeNode.type === 'pointer_type') {
      isPointer = true;
      const inner = typeNode.descendantsOfType('type_identifier')[0];
      typeName = inner?.text ?? typeNode.text.replace(/^\*/, '');
    } else {
      typeName = typeNode.text;
    }
  } else {
    const pType = decl.descendantsOfType('pointer_type')[0];
    if (pType) {
      isPointer = true;
      typeName = pType.descendantsOfType('type_identifier')[0]?.text ?? pType.text.replace(/^\*/, '');
    } else {
      typeName = decl.descendantsOfType('type_identifier')[0]?.text ?? '';
    }
  }

  return { typeName, isPointer, varName };
}

function parseParameters(paramsNode?: SyntaxNode): GoParam[] {
  if (!paramsNode) return [];
  const params: GoParam[] = [];
  const decls = paramsNode.descendantsOfType('parameter_declaration');
  for (const d of decls) {
    const nameNode = d.childByFieldName('name');
    const typeNode = d.childByFieldName('type');
    const name = nameNode?.text ?? '';
    const type = typeNode?.text ?? '';
    if (name) params.push({ name, type });
  }
  return params;
}

export function parseCallExpression(node: SyntaxNode, filePath: string): GoCall {
  const funcNode = node.childByFieldName('function');
  const argsNode = node.childByFieldName('arguments');

  let receiver: string | undefined;
  let method = '';
  let chainParent: GoCall | undefined;

  if (funcNode) {
    if (funcNode.type === 'selector_expression') {
      const operand = funcNode.childByFieldName('operand');
      const field = funcNode.childByFieldName('field');
      method = field?.text ?? '';

      if (operand) {
        if (operand.type === 'call_expression') {
          // Chained call, e.g. r.With(mw).Get(...)
          chainParent = parseCallExpression(operand, filePath);
          receiver = chainParent.receiver ?? chainParent.rawText;
        } else {
          receiver = operand.text;
        }
      }
    } else {
      method = funcNode.text;
    }
  }

  // Get argument nodes
  const argChildren = argsNode ? argsNode.children.filter((c) => c.text !== '(' && c.text !== ')' && c.text !== ',') : [];
  const argTexts = argChildren.map((c) => {
    const raw = c.text.trim();
    if (raw.startsWith('"') && raw.endsWith('"')) {
      try {
        return JSON.parse(raw) as string;
      } catch {
        return raw.slice(1, -1);
      }
    }
    if (raw.startsWith('`') && raw.endsWith('`')) {
      return raw.slice(1, -1);
    }
    return raw;
  });

  return {
    receiver,
    method,
    args: argChildren,
    argTexts,
    file: filePath,
    line: node.line,
    column: node.column,
    rawText: node.text,
    node,
    chainParent,
  };
}

export async function parseGoFile(filePath: string, displayPath: string, source: string): Promise<GoFile> {
  const ast = await parseSource('go', displayPath, source);
  const lines = source.split('\n');

  const imports = new Map<string, string>();
  const structs = new Map<string, GoStruct>();
  const functions = new Map<string, GoFunc>();
  const methods = new Map<string, GoFunc>();
  const calls: GoCall[] = [];
  const assignments: GoVarAssignment[] = [];

  // 1. Imports
  const importDecls = ast.root.descendantsOfType('import_spec');
  for (const imp of importDecls) {
    const pathNode = imp.childByFieldName('path');
    const nameNode = imp.childByFieldName('name');
    if (pathNode) {
      let rawPath = pathNode.text.trim();
      if (rawPath.startsWith('"') && rawPath.endsWith('"')) rawPath = rawPath.slice(1, -1);
      const alias = nameNode ? nameNode.text : rawPath.split('/').pop()!;
      imports.set(alias, rawPath);
    }
  }

  // 2. Structs
  const typeSpecs = sortByPosition(ast.root.descendantsOfType('type_spec'));
  for (const spec of typeSpecs) {
    const nameNode = spec.childByFieldName('name');
    const typeNode = spec.childByFieldName('type');
    if (!nameNode || !typeNode || typeNode.type !== 'struct_type') continue;

    const structName = nameNode.text;
    const fields: GoField[] = [];
    const embedded: string[] = [];

    const fieldDecls = sortByPosition(typeNode.descendantsOfType('field_declaration'));
    for (const f of fieldDecls) {
      const rawTagNode = f.descendantsOfType('raw_string_literal')[0] || f.descendantsOfType('interpreted_string_literal')[0];
      const rawTag = rawTagNode?.text;
      const tags = parseStructTags(rawTag);

      const idNodes = f.descendantsOfType('field_identifier');
      if (idNodes.length === 0) {
        // Embedded struct
        const embNode = f.descendantsOfType('type_identifier')[0] || f.descendantsOfType('qualified_type')[0];
        if (embNode) embedded.push(embNode.text);
      } else {
        const typeIdent = f.childByFieldName('type')?.text ?? f.text;
        const isPointer = f.descendantsOfType('pointer_type').length > 0;
        const isSlice = f.descendantsOfType('slice_type').length > 0;
        const isMap = f.descendantsOfType('map_type').length > 0;

        for (const id of idNodes) {
          fields.push({
            name: id.text,
            type: typeIdent,
            isPointer,
            isSlice,
            isMap,
            tags,
            rawTag,
            line: f.line,
          });
        }
      }
    }

    structs.set(structName, {
      name: structName,
      fields,
      embedded,
      file: displayPath,
      line: spec.line,
    });
  }

  // 3. Functions
  const funcDecls = sortByPosition(ast.root.descendantsOfType('function_declaration'));
  for (const fn of funcDecls) {
    const nameNode = fn.childByFieldName('name');
    if (!nameNode) continue;
    const fnName = nameNode.text;
    const bodyNode = fn.childByFieldName('body');
    const bodyText = bodyNode?.text ?? '';
    const params = parseParameters(fn.childByFieldName('parameters'));
    const checkedMethods = extractMethodChecks(bodyText);

    functions.set(fnName, {
      name: fnName,
      params,
      bodyText,
      bodyNode,
      file: displayPath,
      line: fn.line,
      startLine: fn.line,
      endLine: bodyNode ? fn.line + (bodyText.split('\n').length - 1) : fn.line,
      checkedMethods,
    });
  }

  // 4. Methods (with receiver)
  const methodDecls = sortByPosition(ast.root.descendantsOfType('method_declaration'));
  for (const m of methodDecls) {
    const nameNode = m.childByFieldName('name');
    if (!nameNode) continue;
    const methodName = nameNode.text;
    const receiver = parseReceiver(m.childByFieldName('receiver'));
    const bodyNode = m.childByFieldName('body');
    const bodyText = bodyNode?.text ?? '';
    const params = parseParameters(m.childByFieldName('parameters'));
    const checkedMethods = extractMethodChecks(bodyText);

    const fn: GoFunc = {
      name: methodName,
      receiver,
      params,
      bodyText,
      bodyNode,
      file: displayPath,
      line: m.line,
      startLine: m.line,
      endLine: bodyNode ? m.line + (bodyText.split('\n').length - 1) : m.line,
      checkedMethods,
    };

    if (receiver?.typeName) {
      methods.set(`${receiver.typeName}.${methodName}`, fn);
    }
    // Also index by method name alone if no conflict
    if (!functions.has(methodName)) {
      functions.set(methodName, fn);
    }
  }

  // 5. Calls
  const callNodes = sortByPosition(ast.root.descendantsOfType('call_expression'));
  for (const c of callNodes) {
    calls.push(parseCallExpression(c, displayPath));
  }

  // 6. Variable Assignments
  const shortVars = sortByPosition(ast.root.descendantsOfType('short_var_declaration'));
  for (const sv of shortVars) {
    const left = sv.childByFieldName('left');
    const right = sv.childByFieldName('right');
    if (!left || !right) continue;

    const varName = left.text.trim();
    const valueExpr = right.text.trim();

    let callReceiver: string | undefined;
    let callMethod: string | undefined;
    let callArgs: string[] | undefined;

    const call = right.descendantsOfType('call_expression')[0];
    if (call) {
      const parsedCall = parseCallExpression(call, displayPath);
      callReceiver = parsedCall.receiver;
      callMethod = parsedCall.method;
      callArgs = parsedCall.argTexts;
    }

    assignments.push({
      name: varName,
      valueExpr,
      callReceiver,
      callMethod,
      callArgs,
      line: sv.line,
    });
  }

  const varDecls = sortByPosition(ast.root.descendantsOfType('var_spec'));
  for (const vs of varDecls) {
    const nameNode = vs.childByFieldName('name');
    const valNode = vs.childByFieldName('value');
    if (!nameNode) continue;
    const varName = nameNode.text.trim();
    const valueExpr = valNode ? valNode.text.trim() : '';

    let callReceiver: string | undefined;
    let callMethod: string | undefined;
    let callArgs: string[] | undefined;

    if (valNode) {
      const call = valNode.descendantsOfType('call_expression')[0];
      if (call) {
        const parsedCall = parseCallExpression(call, displayPath);
        callReceiver = parsedCall.receiver;
        callMethod = parsedCall.method;
        callArgs = parsedCall.argTexts;
      }
    }

    assignments.push({
      name: varName,
      valueExpr,
      callReceiver,
      callMethod,
      callArgs,
      line: vs.line,
    });
  }

  return {
    filePath,
    displayPath,
    source,
    lines,
    ast,
    errors: ast.errors,
    imports,
    structs,
    functions,
    methods,
    calls,
    assignments,
  };
}
