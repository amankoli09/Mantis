import type { Endpoint } from '@mantis/core';
import type { PythonClass, PythonParsedFile } from './python-parser.js';

export type EndpointParam = Endpoint['params'][number];

export function pythonTypeToJsonType(pyType?: string): string {
  if (!pyType) return 'string';
  const clean = pyType.trim().toLowerCase();
  if (['str', 'string', 'text', 'uuid'].includes(clean)) return 'string';
  if (['int', 'integer'].includes(clean)) return 'integer';
  if (['float', 'double', 'decimal', 'number'].includes(clean)) return 'number';
  if (['bool', 'boolean'].includes(clean)) return 'boolean';
  if (['dict', 'object', 'mapping'].includes(clean)) return 'object';
  if (clean.startsWith('list') || clean.startsWith('array') || clean.startsWith('set')) return 'array';
  return 'string';
}

export function marshmallowFieldToType(typeAnnotation?: string, rawArgs?: string): { type: string; required: boolean } {
  const clean = (typeAnnotation ?? '').toLowerCase();
  let type = 'string';
  if (clean.includes('int')) type = 'integer';
  else if (clean.includes('float') || clean.includes('number') || clean.includes('decimal')) type = 'number';
  else if (clean.includes('bool')) type = 'boolean';
  else if (clean.includes('list')) type = 'array';
  else if (clean.includes('nested') || clean.includes('dict') || clean.includes('mapping')) type = 'object';

  const required = /required\s*=\s*True/i.test(rawArgs ?? '');
  return { type, required };
}

export class SchemaRegistry {
  private classes = new Map<string, PythonClass>();

  constructor(files: PythonParsedFile[]) {
    for (const f of files) {
      for (const [name, cls] of f.classes) {
        this.classes.set(name, cls);
      }
    }
  }

  getClass(name: string): PythonClass | undefined {
    return this.classes.get(name);
  }

  extractMarshmallowParams(schemaName: string, filePath: string, line: number, location: 'body' | 'query' | 'header' = 'body'): EndpointParam[] {
    const cls = this.classes.get(schemaName);
    if (!cls) return [];

    const params: EndpointParam[] = [];
    for (const field of cls.fields) {
      const { type, required } = marshmallowFieldToType(field.typeAnnotation, field.rawArgs);
      params.push({
        name: field.name,
        in: location,
        required,
        type,
        provenance: { kind: 'declared', filePath, line, column: 1 },
      });
    }
    return params;
  }

  extractPydanticParams(modelName: string, filePath: string, line: number, location: 'body' | 'query' = 'body'): EndpointParam[] {
    const cls = this.classes.get(modelName);
    if (!cls) return [];

    const params: EndpointParam[] = [];
    for (const field of cls.fields) {
      const type = pythonTypeToJsonType(field.typeAnnotation);
      const hasDefault = field.defaultValue !== undefined && field.defaultValue !== '...';
      params.push({
        name: field.name,
        in: location,
        required: !hasDefault,
        type,
        provenance: { kind: 'declared', filePath, line, column: 1 },
      });
    }
    return params;
  }

  extractWTFormsParams(formName: string, filePath: string, line: number): EndpointParam[] {
    const cls = this.classes.get(formName);
    if (!cls) return [];

    const params: EndpointParam[] = [];
    for (const field of cls.fields) {
      const isRequired = /DataRequired|InputRequired/i.test(field.rawArgs ?? '');
      let type = 'string';
      const clean = (field.typeAnnotation ?? '').toLowerCase();
      if (clean.includes('int')) type = 'integer';
      else if (clean.includes('float') || clean.includes('decimal')) type = 'number';
      else if (clean.includes('boolean')) type = 'boolean';

      params.push({
        name: field.name,
        in: 'body',
        required: isRequired,
        type,
        provenance: { kind: 'declared', filePath, line, column: 1 },
      });
    }
    return params;
  }

  extractJsonSchemaLiteralParams(schemaStr: string, filePath: string, line: number): EndpointParam[] {
    const params: EndpointParam[] = [];
    try {
      // Look for properties: {'x': {'type': 'string'}} or "x": {"type": "string"}
      const propMatch = schemaStr.match(/['"]properties['"]\s*:\s*\{([\s\S]*?)\}/);
      if (propMatch) {
        const body = propMatch[1]!;
        const fieldMatches = body.matchAll(/['"]([A-Za-z0-9_]+)['"]\s*:\s*\{([\s\S]*?)\}/g);
        for (const match of fieldMatches) {
          const name = match[1]!;
          const fieldDesc = match[2]!;
          const typeMatch = fieldDesc.match(/['"]type['"]\s*:\s*['"]([A-Za-z]+)['"]/);
          params.push({
            name,
            in: 'body',
            required: 'unknown',
            type: typeMatch ? typeMatch[1]! : 'string',
            provenance: { kind: 'declared', filePath, line, column: 1 },
          });
        }
      }
    } catch {
      /* continue */
    }
    return params;
  }
}
