import type { ClassDeclaration, ClassProperty, File, Node } from '@babel/types';
import traverseModule, { type TraverseOptions } from '@babel/traverse';

type Traverse = (node: Node | Node[], options: TraverseOptions) => void;
const traverse = (typeof traverseModule === 'function' ? traverseModule : traverseModule.default) as unknown as Traverse;

export interface SourceRecord {
  file: string;
  display: string;
  source: string;
  ast: File;
}

export interface ExtractedDtoSchema {
  type: 'object';
  properties: Record<string, Record<string, unknown>>;
  required?: string[];
}

function getDecoratorName(expr: Node): string | undefined {
  if (expr.type === 'Identifier') return expr.name;
  if (expr.type === 'CallExpression') return getDecoratorName(expr.callee);
  return undefined;
}

function getDecoratorArgs(expr: Node): Node[] {
  if (expr.type === 'CallExpression') return expr.arguments as Node[];
  return [];
}

/**
 * Searches across all source ASTs for a class declaration by name.
 */
export function findClassDeclaration(className: string, records: SourceRecord[]): ClassDeclaration | undefined {
  for (const record of records) {
    let found: ClassDeclaration | undefined;
    traverse(record.ast, {
      ClassDeclaration(p) {
        if (p.node.id?.name === className) {
          found = p.node;
          p.stop();
        }
      },
    });
    if (found) return found;
  }
  return undefined;
}

/**
 * Extracts a JSON Schema from a TypeScript / class-validator decorated DTO class.
 */
export function extractDtoSchema(
  classDecl: ClassDeclaration,
  records: SourceRecord[],
  seen = new Set<string>(),
): ExtractedDtoSchema | undefined {
  const className = classDecl.id?.name;
  if (className) {
    if (seen.has(className)) return undefined; // Prevent infinite circular recursion
    seen.add(className);
  }

  const properties: Record<string, Record<string, unknown>> = {};
  const required: string[] = [];
  let hasValidator = false;

  for (const member of classDecl.body.body) {
    if (member.type !== 'ClassProperty' && member.type !== 'ClassPrivateProperty') continue;
    const prop = member as ClassProperty;
    if (prop.key.type !== 'Identifier' && prop.key.type !== 'StringLiteral') continue;
    const propName = prop.key.type === 'Identifier' ? prop.key.name : prop.key.value;

    const propSchema: Record<string, unknown> = {};
    let isOptional = Boolean(prop.optional);

    // 1. Inspect class-validator decorators
    for (const decorator of prop.decorators ?? []) {
      const decName = getDecoratorName(decorator.expression);
      if (!decName) continue;
      const args = getDecoratorArgs(decorator.expression);
      hasValidator = true;

      switch (decName) {
        case 'IsOptional':
          isOptional = true;
          break;
        case 'IsString':
          propSchema.type = 'string';
          break;
        case 'IsNumber':
        case 'IsInt':
          propSchema.type = decName === 'IsInt' ? 'integer' : 'number';
          break;
        case 'IsBoolean':
          propSchema.type = 'boolean';
          break;
        case 'IsArray':
          propSchema.type = 'array';
          break;
        case 'IsEmail':
          propSchema.type = 'string';
          propSchema.format = 'email';
          break;
        case 'IsUUID':
          propSchema.type = 'string';
          propSchema.format = 'uuid';
          break;
        case 'IsUrl':
          propSchema.type = 'string';
          propSchema.format = 'uri';
          break;
        case 'IsDate':
        case 'IsDateString':
          propSchema.type = 'string';
          propSchema.format = 'date-time';
          break;
        case 'IsNotEmpty':
          if (!propSchema.type) propSchema.type = 'string';
          propSchema.minLength = 1;
          break;
        case 'Min':
          if (args[0]?.type === 'NumericLiteral') propSchema.minimum = args[0].value;
          break;
        case 'Max':
          if (args[0]?.type === 'NumericLiteral') propSchema.maximum = args[0].value;
          break;
        case 'MinLength':
          if (args[0]?.type === 'NumericLiteral') propSchema.minLength = args[0].value;
          break;
        case 'MaxLength':
          if (args[0]?.type === 'NumericLiteral') propSchema.maxLength = args[0].value;
          break;
      }
    }

    // 2. Fallback to TypeScript type annotation if type is still unknown
    if (!propSchema.type && prop.typeAnnotation && prop.typeAnnotation.type === 'TSTypeAnnotation') {
      const typeNode = prop.typeAnnotation.typeAnnotation;
      switch (typeNode.type) {
        case 'TSStringKeyword':
          propSchema.type = 'string';
          break;
        case 'TSNumberKeyword':
          propSchema.type = 'number';
          break;
        case 'TSBooleanKeyword':
          propSchema.type = 'boolean';
          break;
        case 'TSArrayType':
          propSchema.type = 'array';
          break;
        case 'TSTypeReference':
          if (typeNode.typeName.type === 'Identifier') {
            const nestedName = typeNode.typeName.name;
            const nestedClass = findClassDeclaration(nestedName, records);
            if (nestedClass) {
              const nestedSchema = extractDtoSchema(nestedClass, records, new Set(seen));
              if (nestedSchema) Object.assign(propSchema, nestedSchema);
            }
          }
          break;
      }
    }

    if (Object.keys(propSchema).length > 0) {
      properties[propName] = propSchema;
      if (!isOptional) {
        required.push(propName);
      }
    }
  }

  if (!hasValidator) return undefined;

  const result: ExtractedDtoSchema = {
    type: 'object',
    properties,
  };
  if (required.length > 0) {
    result.required = required;
  }
  return result;
}
