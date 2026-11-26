import type { PythonClass, PythonField, PythonParsedFile } from './python-parser.js';

export interface PydanticSchema {
  type?: string;
  $ref?: string;
  properties?: Record<string, unknown>;
  required?: string[];
  items?: Record<string, unknown>;
  description?: string;
  [key: string]: unknown;
}

export function isScalarType(typeName: string | undefined): boolean {
  if (!typeName) return true;
  const clean = typeName.replace(/\s*=.*$/, '').trim();
  return /^(?:str|int|float|bool|bytes|UUID|date|datetime|time|Decimal)$/.test(clean) ||
    /^(?:Optional\[(?:str|int|float|bool|bytes|UUID)\]|(?:str|int|float|bool)\s*\|\s*None)$/.test(clean);
}

export function pythonTypeToJsonType(pyType: string | undefined): { type: string; format?: string } {
  if (!pyType) return { type: 'string' };
  const clean = pyType.replace(/\s*=.*$/, '').replace(/Optional\[(.*)\]/, '$1').replace(/(.*)\s*\|\s*None/, '$1').trim();

  switch (clean) {
    case 'int':
      return { type: 'integer' };
    case 'float':
    case 'Decimal':
      return { type: 'number' };
    case 'bool':
      return { type: 'boolean' };
    case 'UUID':
      return { type: 'string', format: 'uuid' };
    case 'datetime':
      return { type: 'string', format: 'date-time' };
    case 'date':
      return { type: 'string', format: 'date' };
    case 'bytes':
      return { type: 'string', format: 'binary' };
    default:
      if (clean.startsWith('list[') || clean.startsWith('List[')) {
        return { type: 'array' };
      }
      return { type: 'string' };
  }
}

export class PydanticModelRegistry {
  private models = new Map<string, { cls: PythonClass; file: PythonParsedFile }>();

  registerFile(file: PythonParsedFile): void {
    for (const [name, cls] of file.classes) {
      this.models.set(name, { cls, file });
    }
  }

  isModel(name: string): boolean {
    const entry = this.models.get(name);
    if (!entry) return false;
    return entry.cls.isPydantic || entry.cls.baseClasses.some((b) => b === 'BaseModel' || this.isModel(b));
  }

  resolveModel(name: string): { cls: PythonClass; file: PythonParsedFile } | undefined {
    return this.models.get(name);
  }

  getAllFields(className: string, visited = new Set<string>()): PythonField[] {
    if (visited.has(className)) return [];
    visited.add(className);

    const entry = this.models.get(className);
    if (!entry) return [];

    const inheritedFields: PythonField[] = [];
    for (const base of entry.cls.baseClasses) {
      if (base !== 'BaseModel' && base !== 'object') {
        inheritedFields.push(...this.getAllFields(base, visited));
      }
    }

    return [...inheritedFields, ...entry.cls.fields];
  }

  generateSchema(className: string, visited = new Set<string>()): PydanticSchema | undefined {
    if (visited.has(className)) {
      return { $ref: `#/components/schemas/${className}` };
    }
    visited.add(className);

    const entry = this.models.get(className);
    if (!entry) return undefined;

    const allFields = this.getAllFields(className);
    const properties: Record<string, unknown> = {};
    const required: string[] = [];

    const isV1 = entry.cls.hasConfig;
    const isV2 = !!entry.cls.modelConfig;

    for (const field of allFields) {
      const wireName = field.alias ?? field.name;
      const typeInfo = pythonTypeToJsonType(field.typeAnnotation);

      const propSchema: Record<string, unknown> = {
        type: typeInfo.type,
        ...(typeInfo.format ? { format: typeInfo.format } : {}),
      };

      if (field.constraints) {
        Object.assign(propSchema, field.constraints);
      }

      // Check if field type references another Pydantic model
      const baseType = field.typeAnnotation?.replace(/^(?:list|List|Optional)\[(.*)\]$/, '$1')?.trim();
      if (baseType && this.isModel(baseType)) {
        const nested = this.generateSchema(baseType, new Set(visited));
        if (nested) {
          if (field.typeAnnotation?.startsWith('list[') || field.typeAnnotation?.startsWith('List[')) {
            propSchema.type = 'array';
            propSchema.items = nested;
          } else {
            Object.assign(propSchema, nested);
            delete propSchema.type;
          }
        }
      }

      properties[wireName] = propSchema;

      // Required logic:
      // If no default value and not Optional -> required
      const isOptional = field.typeAnnotation?.startsWith('Optional[') || field.typeAnnotation?.includes('| None');
      const isFieldRequired = field.defaultValue?.startsWith('Field(...)') || field.defaultValue?.startsWith('Field(...,');
      const hasDefault = field.defaultValue !== undefined && !isFieldRequired && field.defaultValue !== '...' && field.defaultValue !== 'Ellipsis';

      if (!hasDefault && (!isOptional || (!isV1 && isV2))) {
        required.push(wireName);
      }
    }

    return {
      type: 'object',
      properties,
      ...(required.length ? { required } : {}),
    };
  }
}
