import type { Endpoint } from '@mantis/core';
import type { PythonFunction } from './python-parser.js';
import type { SchemaRegistry } from './schemas.js';

type EndpointParam = Endpoint['params'][number];

export function extractConverterParams(routePath: string, filePath: string, line: number): EndpointParam[] {
  const params: EndpointParam[] = [];
  const matches = routePath.matchAll(/<(?:([A-Za-z0-9_]+)(?:\([^>]*\))?:)?([A-Za-z0-9_]+)>/g);

  for (const match of matches) {
    const converter = match[1] ?? 'string';
    const name = match[2]!;

    let type = 'string';
    if (converter === 'int') type = 'integer';
    else if (converter === 'float') type = 'number';
    else if (converter === 'uuid' || converter === 'path' || converter === 'string' || converter === 'any') type = 'string';
    else type = 'unknown';

    params.push({
      name,
      in: 'path',
      required: true,
      type,
      provenance: { kind: 'inferred', filePath, line, column: 1 },
    });
  }
  return params;
}

export function extractHandlerInputs(options: {
  fn?: PythonFunction;
  filePath: string;
  line: number;
  routePath: string;
  schemaRegistry: SchemaRegistry;
}): EndpointParam[] {
  const { fn, filePath, line, routePath, schemaRegistry } = options;
  const params = extractConverterParams(routePath, filePath, line);
  const seen = new Set(params.map((p) => `${p.in}:${p.name}`));

  if (!fn) return params;

  // 1. Direct request attribute reads
  const body = fn.body;
  const patterns: Array<[RegExp, 'query' | 'header' | 'body' | 'path', string]> = [
    [/request\.args(?:\.get(?:list)?\(\s*|\[\s*)['"]([^'"]+)['"]/g, 'query', 'string'],
    [/request\.headers(?:\.get\(\s*|\[\s*)['"]([^'"]+)['"]/g, 'header', 'string'],
    [/request\.cookies(?:\.get\(\s*|\[\s*)['"]([^'"]+)['"]/g, 'header', 'string'],
    [/request\.view_args\s*\[\s*['"]([^'"]+)['"]/g, 'path', 'string'],
    [/request\.(?:form|files)(?:\.get(?:list)?\(\s*|\[\s*)['"]([^'"]+)['"]/g, 'body', 'string'],
    [/request\.(?:json|get_json\([^)]*\))\s*\[\s*['"]([^'"]+)['"]/g, 'body', 'unknown'],
    [/request\.(?:json|get_json\([^)]*\))\.get\(\s*['"]([^'"]+)['"]/g, 'body', 'unknown'],
  ];

  for (const [pattern, where, type] of patterns) {
    for (const match of body.matchAll(pattern)) {
      const name = match[1]!;
      const key = `${where}:${name}`;
      if (!seen.has(key)) {
        seen.add(key);
        params.push({
          name,
          in: where,
          required: 'unknown',
          type,
          provenance: { kind: 'inferred', filePath, line, column: 1 },
        });
      }
    }
  }

  if (/\brequest\.data\b/.test(body) && !seen.has('body:*')) {
    seen.add('body:*');
    params.push({ name: '*', in: 'body', required: 'unknown', type: 'string', provenance: { kind: 'inferred', filePath, line, column: 1 } });
  }

  // 2. Marshmallow: e.g. Pet().load(request.json) or schema.load(request.json)
  const marshmallowMatch = body.match(/([A-Za-z_]\w*)(?:\(\))?\.load\s*\(\s*request\.(?:json|get_json|args|form)/);
  if (marshmallowMatch) {
    const schemaName = marshmallowMatch[1]!;
    const schemaParams = schemaRegistry.extractMarshmallowParams(schemaName, filePath, line);
    for (const sp of schemaParams) {
      const key = `${sp.in}:${sp.name}`;
      if (!seen.has(key)) {
        seen.add(key);
        params.push(sp);
      }
    }
  }

  // 3. Pydantic: e.g. Pet(**request.json) or Pet.model_validate(request.get_json())
  const pydanticMatch = body.match(/([A-Za-z_]\w*)(?:\.model_validate\s*\(\s*request\.(?:json|get_json)|\s*\(\s*\*\*request\.(?:json|get_json))/);
  if (pydanticMatch) {
    const modelName = pydanticMatch[1]!;
    const modelParams = schemaRegistry.extractPydanticParams(modelName, filePath, line);
    for (const mp of modelParams) {
      const key = `${mp.in}:${mp.name}`;
      if (!seen.has(key)) {
        seen.add(key);
        params.push(mp);
      }
    }
  }

  // 4. flask_pydantic: @validate() decorator with typed parameters e.g. body: Pet, query: QueryPet
  const hasValidateDec = fn.decorators.some((d) => d.method === 'validate');
  if (hasValidateDec) {
    for (const param of fn.params) {
      if (param.typeAnnotation) {
        const loc = param.name === 'query' ? 'query' : 'body';
        const modelParams = schemaRegistry.extractPydanticParams(param.typeAnnotation, filePath, line, loc);
        for (const mp of modelParams) {
          const key = `${mp.in}:${mp.name}`;
          if (!seen.has(key)) {
            seen.add(key);
            params.push(mp);
          }
        }
      }
    }
  }

  // 5. webargs: @use_args(schema, location='json' | 'query')
  const useArgsDec = fn.decorators.find((d) => d.method === 'use_args' || d.method === 'use_kwargs');
  if (useArgsDec) {
    const locMatch = useArgsDec.rawArgs.match(/location\s*=\s*['"]([^'"]+)['"]/);
    const loc = locMatch ? (locMatch[1] === 'query' ? 'query' : locMatch[1] === 'headers' ? 'header' : 'body') : 'body';

    // Literal dict schema: @use_args({'limit': 1}, location='query')
    const literalMatch = useArgsDec.rawArgs.match(/\{\s*['"]([A-Za-z0-9_]+)['"]\s*:\s*([^,}]+)/);
    if (literalMatch) {
      const name = literalMatch[1]!;
      const key = `${loc}:${name}`;
      if (!seen.has(key)) {
        seen.add(key);
        params.push({
          name,
          in: loc,
          required: false,
          type: 'integer',
          provenance: { kind: 'declared', filePath, line, column: 1 },
        });
      }
    } else {
      // Schema class reference
      const schemaName = useArgsDec.rawArgs.split(',')[0]!.replace(/[()]/g, '').trim();
      const schemaParams = schemaRegistry.extractMarshmallowParams(schemaName, filePath, line, loc);
      for (const sp of schemaParams) {
        const key = `${sp.in}:${sp.name}`;
        if (!seen.has(key)) {
          seen.add(key);
          params.push(sp);
        }
      }
    }
  }

  // 6. WTForms: Form(request.form)
  const wtformsMatch = body.match(/([A-Za-z_]\w*)\s*\(\s*request\.form\s*\)/);
  if (wtformsMatch) {
    const formName = wtformsMatch[1]!;
    const formParams = schemaRegistry.extractWTFormsParams(formName, filePath, line);
    for (const fp of formParams) {
      const key = `${fp.in}:${fp.name}`;
      if (!seen.has(key)) {
        seen.add(key);
        params.push(fp);
      }
    }
  }

  // 7. jsonschema: validate(request.json, schema)
  const jsonschemaMatch = body.match(/validate\s*\(\s*request\.(?:json|get_json\([^)]*\))\s*,\s*(\{[\s\S]*?\})/);
  if (jsonschemaMatch) {
    const schemaLiteral = jsonschemaMatch[1]!;
    const jsonParams = schemaRegistry.extractJsonSchemaLiteralParams(schemaLiteral, filePath, line);
    for (const jp of jsonParams) {
      const key = `${jp.in}:${jp.name}`;
      if (!seen.has(key)) {
        seen.add(key);
        params.push(jp);
      }
    }
  }

  return params;
}
