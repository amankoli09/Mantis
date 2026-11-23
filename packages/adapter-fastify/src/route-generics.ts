import type { CallExpression, File, Node, TSType, TSTypeElement } from '@babel/types';
import { createDiagnostic, type Diagnostic, type Endpoint, type ParamLocation } from '@mantis/core';

const positions: Record<string, ParamLocation> = { Params: 'path', Querystring: 'query', Headers: 'header', Body: 'body' };
const primitive: Record<string, string> = { TSStringKeyword: 'string', TSNumberKeyword: 'number', TSBooleanKeyword: 'boolean' };
function name(node: Node): string | undefined { return node.type === 'Identifier' ? node.name : node.type === 'StringLiteral' ? node.value : undefined; }

/** TypeScript generics declare types, not runtime validation or requiredness. */
export function applyRouteGenerics(ast: File, call: CallExpression, endpoint: Endpoint, file: string, diagnostics: Diagnostic[]): void {
  const parameters = call.typeParameters;
  if (!parameters || parameters.type !== 'TSTypeParameterInstantiation') return;
  const warn = (node: Node, feature: string) => diagnostics.push(createDiagnostic('MT-R005', {feature}, {file, line: node.loc?.start.line ?? 1, column: node.loc?.start.column ?? 0}));
  const definitions = new Map<string, TSTypeElement[] | undefined>();
  const add = (key: string, value: TSTypeElement[] | undefined) => {
    if (definitions.has(key)) definitions.set(key, undefined); else definitions.set(key, value);
  };
  for (const statement of ast.program.body) {
    const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
    if (declaration?.type === 'TSTypeAliasDeclaration') add(declaration.id.name, declaration.typeAnnotation.type === 'TSTypeLiteral' ? declaration.typeAnnotation.members : undefined);
    if (declaration?.type === 'TSInterfaceDeclaration') add(declaration.id.name, declaration.extends?.length ? undefined : declaration.body.body);
  }
  const members = (type: TSType | undefined): TSTypeElement[] | undefined => {
    if (type?.type === 'TSTypeLiteral') return type.members;
    if (type?.type === 'TSTypeReference' && type.typeName.type === 'Identifier' && !type.typeParameters) return definitions.get(type.typeName.name);
    return undefined;
  };
  const root = members(parameters.params[0]);
  if (!root) { warn(parameters, 'Fastify route generic cannot be statically resolved'); return; }
  for (const section of root) {
    if (section.type !== 'TSPropertySignature' || section.computed) { warn(section, 'unsupported Fastify route generic member'); continue; }
    const sectionName = name(section.key) ?? '';
    const location = Object.hasOwn(positions, sectionName) ? positions[sectionName] : undefined;
    if (!location) continue;
    const fields = members(section.typeAnnotation?.typeAnnotation);
    if (!fields) { warn(section, `Fastify ${name(section.key)} generic cannot be statically resolved`); continue; }
    for (const entry of fields) {
      if (entry.type !== 'TSPropertySignature' || entry.computed || !name(entry.key)) { warn(entry, 'unsupported Fastify request type member'); continue; }
      const paramName = name(entry.key)!;
      const kind = entry.typeAnnotation?.typeAnnotation.type;
      const type = kind ? primitive[kind] : undefined;
      if (!type) warn(entry, `Fastify request type for ${paramName} is unsupported`);
      const existing = endpoint.params.find(p => p.in === location && p.name === paramName);
      if (existing?.type && type && existing.type !== type) { warn(entry, `Fastify declared type for ${paramName} conflicts with schema evidence`); continue; }
      if (existing) { if (type && !existing.type) existing.type = type; continue; }
      endpoint.params.push({name:paramName,in:location,required:'unknown',...(type ? {type} : {}),provenance:{kind:'declared',filePath:file,line:entry.loc?.start.line ?? 1,column:entry.loc?.start.column ?? 0}});
    }
  }
}
