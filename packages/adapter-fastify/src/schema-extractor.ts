import type { Node, ObjectExpression } from '@babel/types';
import type { NodePath, Binding } from '@babel/traverse';
import type { Endpoint, Diagnostic } from '@mantis/core';
import { createDiagnostic } from '@mantis/core';

const optionalSchemas = new WeakSet<object>();
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
function literal(node: Node | null | undefined, scope: NodePath['scope'], seen = new Set<Binding>(), depth = 0): Json | undefined {
  if (!node || depth > 64) return undefined;
  if (node.type === 'StringLiteral' || node.type === 'BooleanLiteral' || node.type === 'NumericLiteral') return node.value;
  if (node.type === 'NullLiteral') return null;
  if (node.type === 'UnaryExpression' && (node.operator === '-' || node.operator === '+') && node.argument.type === 'NumericLiteral') return node.operator === '-' ? -node.argument.value : node.argument.value;
  if (node.type === 'TSAsExpression' || node.type === 'TSTypeAssertion') return literal(node.expression, scope, seen, depth + 1);
  if (node.type === 'Identifier') {
    const binding = scope.getBinding(node.name);
    if (!binding?.constant || binding.kind !== 'const' || seen.has(binding) || !binding.path.isVariableDeclarator()) return undefined;
    return literal(binding.path.node.init, binding.path.scope, new Set([...seen, binding]), depth + 1);
  }
  if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && !node.callee.computed && node.callee.object.type === 'Identifier' && node.callee.property.type === 'Identifier') {
    const binding = scope.getBinding(node.callee.object.name);
    if (!binding?.constant || !binding.path.isImportSpecifier() || !binding.path.parentPath?.isImportDeclaration() || binding.path.parentPath.node.source.value !== '@sinclair/typebox' || binding.path.parentPath.node.importKind === 'type' || binding.path.node.importKind === 'type' || binding.path.node.imported.type !== 'Identifier' || binding.path.node.imported.name !== 'Type') return undefined;
    const name = node.callee.property.name;
    const args = node.arguments.map(arg => literal(arg, scope, new Set(seen), depth + 1));
    const primitives: Record<string,string> = {String:'string', Number:'number', Integer:'integer', Boolean:'boolean', Null:'null'};
    if (name in primitives) return args.length === 0 ? {type:primitives[name]!} : args.length === 1 && object(args[0]) ? {type:primitives[name]!, ...args[0]} : undefined;
    if (name === 'Optional' && args.length === 1 && object(args[0])) { optionalSchemas.add(args[0]); return args[0]; }
    if (name === 'Readonly' && args.length === 1 && object(args[0])) return args[0];
    if (name === 'Literal' && args.length === 1 && (typeof args[0] === 'string' || typeof args[0] === 'number' || typeof args[0] === 'boolean')) return {const:args[0],type:typeof args[0]};
    if (name === 'Array' && object(args[0]) && args.length <= 2 && (args.length < 2 || object(args[1]))) return {type:'array', items:args[0], ...(args[1] as Record<string,Json> | undefined)};
    if (name === 'Union' && Array.isArray(args[0]) && args[0].every(object) && args.length === 1) return {anyOf:args[0]};
    if (name === 'Object' && object(args[0]) && args.length <= 2 && (args.length < 2 || object(args[1]))) {
      const properties = args[0];
      if (!Object.values(properties).every(object)) return undefined;
      const required = Object.keys(properties).filter(key => !optionalSchemas.has(properties[key] as object));
      return {type:'object', properties, ...(required.length ? {required} : {}), ...(args[1] as Record<string,Json> | undefined)};
    }
    return undefined;
  }
  if (node.type === 'ArrayExpression') {
    const values = node.elements.map(item => literal(item, scope, new Set(seen), depth + 1));
    return values.some(value => value === undefined) ? undefined : values as Json[];
  }
  if (node.type === 'ObjectExpression') {
    const result: Record<string, Json> = Object.create(null);
    for (const item of node.properties) {
      if (item.type !== 'ObjectProperty' || item.computed) return undefined;
      const key = item.key.type === 'Identifier' ? item.key.name : item.key.type === 'StringLiteral' || item.key.type === 'NumericLiteral' ? String(item.key.value) : undefined;
      const value = literal(item.value, scope, new Set(seen), depth + 1);
      if (key === undefined || value === undefined) return undefined;
      result[key] = value;
    }
    return result;
  }
  return undefined;
}
function object(value: Json | undefined): value is Record<string, Json> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Extract declared JSON Schema without evaluating target expressions. */
export function applyRouteSchema(endpoint: Endpoint, options: ObjectExpression | undefined, scope: NodePath['scope'], file: string, diagnostics: Diagnostic[]): void {
  const field = options?.properties.find(item => item.type === 'ObjectProperty' && !item.computed && ((item.key.type === 'Identifier' && item.key.name === 'schema') || (item.key.type === 'StringLiteral' && item.key.value === 'schema')));
  if (!field || field.type !== 'ObjectProperty') return;
  const unsafeOptions = options?.properties.some(item => item.type !== 'ObjectProperty' || item.computed);
  const schemaFields = options?.properties.filter(item => item.type === 'ObjectProperty' && !item.computed && ((item.key.type === 'Identifier' && item.key.name === 'schema') || (item.key.type === 'StringLiteral' && item.key.value === 'schema'))).length;
  const schema = unsafeOptions || schemaFields !== 1 ? undefined : literal(field.value, scope);
  const provenance = { kind: 'declared' as const, filePath: file, line: field.loc?.start.line ?? 1, column: field.loc?.start.column ?? 0 };
  const warn = (feature: string) => diagnostics.push(createDiagnostic('MT-R005', { feature }, { file, line: provenance.line, column: provenance.column }));
  if (!object(schema)) { warn('route schema cannot be resolved without executing code'); return; }
  for (const [key, location] of [['params', 'path'], ['querystring', 'query'], ['headers', 'header'], ['body', 'body']] as const) {
    const definition = schema[key];
    if (definition === undefined) continue;
    if (!object(definition)) { warn(`${key} schema is not a supported JSON Schema object`); continue; }
    if (key === 'body') endpoint.requestBody = { contentType: 'application/json', required: false, schema: definition, provenance };
    // Retain composition/reference constraints rather than fabricating flattened properties.
    if ('$ref' in definition || 'allOf' in definition || 'anyOf' in definition || 'oneOf' in definition) warn(`${key} schema reference or composition requires further resolution`);
    if (!object(definition.properties)) continue;
    for (const [name, property] of Object.entries(definition.properties)) {
      if (!object(property)) { warn(`${key}.${name} uses an unsupported property schema`); continue; }
      const existing = endpoint.params.find(param => param.in === location && param.name === name);
      const param = { name, in: location, required: location === 'path' && existing?.required === true ? true : Array.isArray(definition.required) ? definition.required.includes(name) : false, ...(typeof property.type === 'string' ? { type: property.type } : {}), schema: property, provenance };
      if (existing) Object.assign(existing, param); else endpoint.params.push(param);
    }
  }
  if (object(schema.response)) for (const [status, definition] of Object.entries(schema.response)) {
    if (!/^[1-5][0-9]{2}$/.test(status) || !object(definition)) { warn(`response schema status ${status} cannot be represented`); continue; }
    endpoint.responses.push({ statusCode: Number(status), contentType: 'application/json', schema: definition });
  }
}
