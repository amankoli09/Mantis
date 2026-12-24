import type { Node, ObjectExpression, ObjectProperty } from '@babel/types';
import type { Scope } from '@babel/traverse';
import type { ParamDefinition } from '@mantis/core';

function fields(node: Node | undefined):
  Map<string, ObjectProperty> | undefined {
  if (node?.type !== 'ObjectExpression' ||
      node.properties.length > 128) {
    return undefined;
  }

  const result = new Map<string, ObjectProperty>();

  for (const property of node.properties) {
    if (property.type !== 'ObjectProperty' ||
        property.computed) {
      return undefined;
    }

    const name = property.key.type === 'Identifier'
      ? property.key.name
      : property.key.type === 'StringLiteral'
        ? property.key.value
        : undefined;

    if (!name ||
        result.has(name) ||
        ['__proto__', 'constructor', 'prototype'].includes(name)) {
      return undefined;
    }

    result.set(name, property);
  }

  return result;
}

function resolveObject(
  node: Node | undefined,
  scope: Scope
): { node: ObjectExpression; scope: Scope } | undefined {
  if (node?.type === 'ObjectExpression') {
    return { node, scope };
  }

  if (node?.type !== 'Identifier') return undefined;

  const binding = scope.getBinding(node.name);

  if (!binding?.constant ||
      binding.kind !== 'const' ||
      !binding.path.isVariableDeclarator() ||
      binding.referencePaths.length !== 1 ||
      binding.referencePaths[0]?.node !== node ||
      (binding.path.node.end ?? Infinity) >= (node.start ?? -1) ||
      binding.path.parentPath?.parentPath?.isExportNamedDeclaration()) {
    return undefined;
  }

  const init = binding.path.node.init;

  if (init?.type !== 'ObjectExpression') return undefined;

  return {
    node: init,
    scope: binding.path.scope
  };
}

const types = new Set([
  'string', 'number', 'integer', 'boolean', 'null'
]);

const numericRules = new Set([
  'minimum', 'maximum',
  'exclusiveMinimum', 'exclusiveMaximum',
  'multipleOf', 'minLength', 'maxLength'
]);

function extractFieldSchema(
  node: Node | undefined,
  impliedType?: string
): Record<string, unknown> | undefined {
  const props = node
    ? fields(node)
    : impliedType
      ? new Map<string, ObjectProperty>()
      : undefined;

  if (!props) return undefined;

  const declared = props.get('type')?.value;

  if (impliedType && declared) return undefined;

  const type = impliedType ??
    (declared?.type === 'StringLiteral'
      ? declared.value
      : undefined);

  if (!type || !types.has(type)) return undefined;

  const schema: Record<string, unknown> = { type };

  for (const [key, property] of props) {
    const value = property.value;

    if (key === 'type') continue;

    if (numericRules.has(key)) {
      if (value.type !== 'NumericLiteral' ||
          !Number.isFinite(value.value)) {
        return undefined;
      }

      if ((key === 'minLength' || key === 'maxLength') &&
          (!Number.isInteger(value.value) ||
            value.value < 0 || value.value > 4096)) {
        return undefined;
      }

      schema[key] = value.value;
      continue;
    }

    if (key === 'format' || key === 'description' ||
        key === 'title') {
      if (value.type !== 'StringLiteral' ||
          value.value.length > 256) {
        return undefined;
      }

      schema[key] = value.value;
      continue;
    }

    if (key === 'enum') {
      if (value.type !== 'ArrayExpression' ||
          value.elements.length === 0 ||
          value.elements.length > 64) {
        return undefined;
      }

      const values: Array<string | number | boolean | null> = [];

      for (const element of value.elements) {
        if (element?.type === 'StringLiteral' ||
            element?.type === 'NumericLiteral' ||
            element?.type === 'BooleanLiteral') {
          values.push(element.value);
        } else if (element?.type === 'NullLiteral') {
          values.push(null);
        } else {
          return undefined;
        }
      }

      schema.enum = values;
      continue;
    }

    return undefined;
  }

  return schema;
}

function importedBuilderMethod(
  node: Node,
  scope: Scope,
  exportName: string,
  modules: string[]
): string | undefined {
  if (node.type !== 'CallExpression' ||
      node.callee.type !== 'MemberExpression' ||
      node.callee.computed ||
      node.callee.object.type !== 'Identifier' ||
      node.callee.property.type !== 'Identifier') {
    return undefined;
  }

  const binding = scope.getBinding(node.callee.object.name);

  if (!binding?.constant ||
      !binding.path.isImportSpecifier()) {
    return undefined;
  }

  if (binding.path.node.importKind === 'type') {
    return undefined;
  }

  const imported = binding.path.node.imported;

  if (imported.type !== 'Identifier' ||
      imported.name !== exportName) {
    return undefined;
  }

  const declaration = binding.path.parentPath;

  if (!declaration?.isImportDeclaration() ||
      declaration.node.importKind === 'type' ||
      !modules.includes(declaration.node.source.value)) {
    return undefined;
  }

  for (const reference of binding.referencePaths) {
    const member = reference.parentPath;
    const call = member?.parentPath;

    if (!member?.isMemberExpression() ||
        member.node.object !== reference.node ||
        member.node.computed ||
        !call?.isCallExpression() ||
        call.node.callee !== member.node) {
      return undefined;
    }
  }

  return node.callee.property.name;
}

function typeBoxMethod(
  node: Node,
  scope: Scope
): string | undefined {
  return importedBuilderMethod(
    node, scope, 'Type',
    ['@sinclair/typebox', '@fastify/type-provider-typebox']
  );
}

function zodMethod(
  node: Node,
  scope: Scope
): string | undefined {
  return importedBuilderMethod(
    node, scope, 'z',
    ['zod', 'zod/v3', 'zod/v4']
  );
}

function typeBoxField(
  node: Node,
  scope: Scope
): { schema: Record<string, unknown>; optional: boolean } | undefined {
  let current = node;
  let optional = false;

  if (typeBoxMethod(current, scope) === 'Optional') {
    if (current.type !== 'CallExpression' ||
        current.arguments.length !== 1 ||
        !current.arguments[0]) {
      return undefined;
    }

    current = current.arguments[0];
    optional = true;
  }

  if (current.type !== 'CallExpression' ||
      current.arguments.length > 1) {
    return undefined;
  }

  const method = typeBoxMethod(current, scope);

  const type = method === 'String' ? 'string'
    : method === 'Number' ? 'number'
    : method === 'Integer' ? 'integer'
    : method === 'Boolean' ? 'boolean'
    : method === 'Null' ? 'null'
    : undefined;

  if (!type) return undefined;

  const schema = extractFieldSchema(current.arguments[0], type);

  return schema ? { schema, optional } : undefined;
}

function extractTypeBoxParams(
  node: Node | undefined,
  scope: Scope,
  location: ParamDefinition['in'],
  filePath: string
): ParamDefinition[] {
  if (node?.type !== 'CallExpression' ||
      typeBoxMethod(node, scope) !== 'Object' ||
      node.arguments.length !== 1) {
    return [];
  }

  const properties = fields(node.arguments[0]);

  if (!properties) return [];

  const params: ParamDefinition[] = [];

  for (const [name, property] of properties) {
    const inferred = typeBoxField(property.value, scope);

    if (!inferred) continue;

    params.push({
      name,
      in: location,
      required: location === 'path' || !inferred.optional,
      type: String(inferred.schema.type),
      schema: inferred.schema,
      provenance: {
        kind: 'declared',
        filePath,
        line: property.loc?.start.line ?? 1,
        column: property.loc?.start.column ?? 0,
      },
    });
  }

  return params;
}

function zodField(
  node: Node,
  scope: Scope,
  depth = 0
): { schema: Record<string, unknown>; optional: boolean } | undefined {
  if (depth > 16 ||
      node.type !== 'CallExpression' ||
      node.callee.type !== 'MemberExpression' ||
      node.callee.computed ||
      node.callee.property.type !== 'Identifier') {
    return undefined;
  }

  const method = zodMethod(node, scope);

  if (method) {
    const allowed = ['string', 'number', 'boolean', 'null'];

    if (!allowed.includes(method) ||
        node.arguments.length !== 0) {
      return undefined;
    }

    return {
      schema: { type: method },
      optional: false
    };
  }

  const previous = zodField(
    node.callee.object,
    scope,
    depth + 1
  );

  if (!previous || previous.optional) return undefined;

  const schema = { ...previous.schema };
  const modifier = node.callee.property.name;

  if (modifier === 'optional' &&
      node.arguments.length === 0) {
    return { schema, optional: true };
  }

  if (modifier === 'int' &&
      node.arguments.length === 0 &&
      ['number', 'integer'].includes(String(schema.type))) {
    schema.type = 'integer';
    return { schema, optional: false };
  }

  if (['email', 'uuid', 'url'].includes(modifier) &&
      node.arguments.length === 0 &&
      schema.type === 'string' &&
      (!schema.format || schema.format === modifier)) {

    schema.format = modifier === 'url' ? 'uri' : modifier;
    return { schema, optional: false };
  }

  if (modifier === 'min' || modifier === 'max') {
    const argument = node.arguments[0];

    if (node.arguments.length !== 1 ||
        argument?.type !== 'NumericLiteral' ||
        !Number.isFinite(argument.value)) {
      return undefined;
    }

    let key: string;

    if (schema.type === 'string') {
      if (!Number.isInteger(argument.value) ||
          argument.value < 0 ||
          argument.value > 4096) {
        return undefined;
      }

      key = modifier === 'min' ? 'minLength' : 'maxLength';
    } else if (
      schema.type === 'number' ||
      schema.type === 'integer'
    ) {
      key = modifier === 'min' ? 'minimum' : 'maximum';
    } else {
      return undefined;
    }

    const existing = schema[key];

    schema[key] = typeof existing === 'number'
      ? modifier === 'min'
        ? Math.max(existing, argument.value)
        : Math.min(existing, argument.value)
      : argument.value;

    return { schema, optional: false };
  }

  return undefined;
}

function extractZodParams(
  node: Node | undefined,
  scope: Scope,
  location: ParamDefinition['in'],
  filePath: string
): ParamDefinition[] {
  if (node?.type !== 'CallExpression' ||
      zodMethod(node, scope) !== 'object' ||
      node.arguments.length !== 1) {
    return [];
  }

  const properties = fields(node.arguments[0]);

  if (!properties) return [];

  const params: ParamDefinition[] = [];

  for (const [name, property] of properties) {
    const inferred = zodField(property.value, scope);

    if (!inferred) continue;

    params.push({
      name,
      in: location,
      type: String(inferred.schema.type),
      required: location === 'path' || !inferred.optional,
      schema: inferred.schema,
      provenance: {
        kind: 'declared',
        filePath,
        line: property.loc?.start.line ?? 1,
        column: property.loc?.start.column ?? 0,
      },
    });
  }

  return params;
}

export function extractFastifySchemaParams(
  options: ObjectExpression | undefined,
  filePath: string,
  scope: Scope
): ParamDefinition[] {
  const optionFields = fields(options);
  const schemaSource = resolveObject(
    optionFields?.get('schema')?.value,
    scope
  );

  if (!schemaSource) return [];

  const schema = fields(schemaSource.node);

  if (!schema) return [];

  const sections = [
    ['params', 'path'],
    ['querystring', 'query'],
    ['headers', 'header'],
    ['body', 'body'],
  ] as const;

  const params: ParamDefinition[] = [];

  for (const [sectionName, location] of sections) {
    const sectionSource = resolveObject(
      schema.get(sectionName)?.value,
      schemaSource.scope
    );

    if (!sectionSource) {
      const sectionNode = schema.get(sectionName)?.value;

      const typeBox = extractTypeBoxParams(
        sectionNode,
        schemaSource.scope,
        location,
        filePath
      );

      const inferred = typeBox.length
        ? typeBox
        : extractZodParams(
            sectionNode,
            schemaSource.scope,
            location,
            filePath
          );

      params.push(...inferred.slice(0, 128 - params.length));

      if (params.length >= 128) return params;

      continue;
    }

    const section = fields(sectionSource.node);

    if (!section) continue;

    const allowed = new Set([
      'type', 'properties', 'required',
      'additionalProperties', 'description', 'title'
    ]);

    if ([...section.keys()].some(key => !allowed.has(key))) {
      continue;
    }

    const type = section.get('type')?.value;

    if (type?.type !== 'StringLiteral' ||
        type.value !== 'object') {
      continue;
    }

    const properties = fields(section.get('properties')?.value);

    if (!properties) continue;

    const requiredNode = section.get('required')?.value;
    const required = new Set<string>();

    if (requiredNode) {
      if (requiredNode.type !== 'ArrayExpression' ||
          requiredNode.elements.length > 128 ||
          requiredNode.elements.some(
            item => item?.type !== 'StringLiteral'
          )) {
        continue;
      }

      for (const item of requiredNode.elements) {
        if (item?.type === 'StringLiteral') {
          required.add(item.value);
        }
      }
    }

    for (const [name, property] of properties) {
      if (params.length >= 128) return params;

      const definition = extractFieldSchema(property.value);

      if (!definition) continue;

      params.push({
        name,
        in: location,
        required: location === 'path' || required.has(name),
        type: String(definition.type),
        schema: definition,
        provenance: {
          kind: 'declared',
          filePath,
          line: property.loc?.start.line ?? 1,
          column: property.loc?.start.column ?? 0,
        },
      });
    }
  }

  return params;
}
