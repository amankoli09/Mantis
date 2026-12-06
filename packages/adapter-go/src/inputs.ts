import type { Endpoint } from '@mantis/core';
import type { GoField, GoFile, GoFunc, GoStruct } from './types.js';

type ParamDefinition = Endpoint['params'][number];

function mapGoTypeToSchemaType(goType: string): string {
  const clean = goType.replace(/^\*/, '').trim();
  if (clean.startsWith('[]')) return 'array';
  if (clean.startsWith('map[')) return 'object';
  if (['int', 'int8', 'int16', 'int32', 'int64', 'uint', 'uint8', 'uint16', 'uint32', 'uint64', 'byte', 'rune'].includes(clean)) {
    return 'integer';
  }
  if (['float32', 'float64'].includes(clean)) {
    return 'number';
  }
  if (clean === 'bool') {
    return 'boolean';
  }
  if (clean === 'string') {
    return 'string';
  }
  return 'string';
}

export function extractPathParams(pattern: string, filePath: string, line: number): ParamDefinition[] {
  const params: ParamDefinition[] = [];
  const seen = new Set<string>();

  // Match:
  // 1. Go 1.22: {id}, {path...} (ignore {$} exact root)
  // 2. Chi regex: {id:[0-9]+}
  // 3. Gin/Echo: :id, *path
  const matches = pattern.matchAll(/(?:\{([A-Za-z_]\w*)(?:\.\.\.|:[^}]+)?\}|(?<!\{)\$|:([A-Za-z_]\w*)|\*([A-Za-z_]\w*))/g);

  for (const m of matches) {
    const name = m[1] ?? m[2] ?? m[3];
    if (!name || name === '$' || seen.has(name)) continue;
    seen.add(name);
    params.push({
      name,
      in: 'path',
      required: true,
      type: 'string',
      provenance: {
        kind: 'literal',
        filePath,
        line,
        column: 0,
      },
    });
  }

  return params;
}

export function resolveStructHierarchy(
  structName: string,
  allFiles: GoFile[],
  visited = new Set<string>(),
): GoField[] {
  if (visited.has(structName)) return [];
  visited.add(structName);

  let targetStruct: GoStruct | undefined;
  for (const f of allFiles) {
    if (f.structs.has(structName)) {
      targetStruct = f.structs.get(structName);
      break;
    }
  }

  if (!targetStruct) return [];

  const fields: GoField[] = [...targetStruct.fields];

  // Resolve embedded structs
  for (const emb of targetStruct.embedded) {
    const simpleName = emb.split('.').pop()!;
    const embFields = resolveStructHierarchy(simpleName, allFiles, visited);
    fields.push(...embFields);
  }

  return fields;
}

export function extractParamsFromStructFields(
  fields: GoField[],
  filePath: string,
  line: number,
  defaultIn: 'body' | 'query' = 'body',
): ParamDefinition[] {
  const params: ParamDefinition[] = [];
  const seen = new Set<string>();

  for (const field of fields) {
    let inWhere: 'path' | 'query' | 'header' | 'body' = defaultIn;
    let paramName = field.name;

    const jsonTag = field.tags.get('json');
    const uriTag = field.tags.get('uri') ?? field.tags.get('param');
    const headerTag = field.tags.get('header');
    const queryTag = field.tags.get('query') ?? field.tags.get('form');

    if (jsonTag && jsonTag !== '-') {
      paramName = jsonTag.split(',')[0] || field.name;
      inWhere = 'body';
    } else if (uriTag) {
      paramName = uriTag.split(',')[0] || field.name;
      inWhere = 'path';
    } else if (headerTag) {
      paramName = headerTag.split(',')[0] || field.name;
      inWhere = 'header';
    } else if (queryTag) {
      paramName = queryTag.split(',')[0] || field.name;
      inWhere = 'query';
    }

    const key = `${inWhere}:${paramName}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const validateTag = field.tags.get('validate') ?? '';
    const bindingTag = field.tags.get('binding') ?? '';
    const isRequired =
      validateTag.split(',').includes('required') ||
      bindingTag.split(',').includes('required') ||
      bindingTag.includes('required');

    params.push({
      name: paramName,
      in: inWhere,
      required: isRequired ? true : field.isPointer ? false : 'unknown',
      type: mapGoTypeToSchemaType(field.type),
      provenance: {
        kind: 'declared',
        filePath,
        line,
        column: 0,
      },
    });
  }

  return params;
}

export function extractHandlerInputs(
  fn: GoFunc | undefined,
  pattern: string,
  filePath: string,
  routeLine: number,
  allFiles: GoFile[] = [],
): ParamDefinition[] {
  const params = extractPathParams(pattern, filePath, routeLine);
  const seen = new Set<string>(params.map((p) => `${p.in}:${p.name}`));

  if (!fn) return params;
  const body = fn.bodyText;

  // 1. URL Path reads: c.Param("id"), chi.URLParam(r, "id")
  for (const m of body.matchAll(/(?:Param|URLParam)\s*\([^)]*?"([^"]+)"/g)) {
    const name = m[1]!;
    const key = `path:${name}`;
    if (!seen.has(key)) {
      seen.add(key);
      params.push({
        name,
        in: 'path',
        required: true,
        type: 'string',
        provenance: {
          kind: 'inferred',
          filePath,
          line: routeLine,
          column: 0,
        },
      });
    }
  }

  // 2. Query reads:
  // - r.URL.Query().Get("q")
  // - c.Query("q"), c.DefaultQuery("q", ...), c.GetQuery("q")
  // - c.QueryParam("q")
  for (const m of body.matchAll(/(?:URL\.Query\(\)\.Get|QueryParam|Query|DefaultQuery|GetQuery)\s*\(\s*"([^"]+)"/g)) {
    const name = m[1]!;
    const key = `query:${name}`;
    if (!seen.has(key)) {
      seen.add(key);
      params.push({
        name,
        in: 'query',
        required: 'unknown',
        provenance: {
          kind: 'inferred',
          filePath,
          line: routeLine,
          column: 0,
        },
      });
    }
  }

  // 3. Header reads:
  // - r.Header.Get("X-Token")
  // - c.GetHeader("X-Token")
  // - c.Request().Header.Get("X-Token")
  for (const m of body.matchAll(/(?:Header\.Get|GetHeader)\s*\(\s*"([^"]+)"/g)) {
    const name = m[1]!;
    const key = `header:${name}`;
    if (!seen.has(key)) {
      seen.add(key);
      params.push({
        name,
        in: 'header',
        required: 'unknown',
        provenance: {
          kind: 'inferred',
          filePath,
          line: routeLine,
          column: 0,
        },
      });
    }
  }

  // 4. Form reads:
  // - r.FormValue("x"), c.PostForm("x")
  for (const m of body.matchAll(/(?:PostForm|FormValue)\s*\(\s*"([^"]+)"/g)) {
    const name = m[1]!;
    const key = `query:${name}`;
    if (!seen.has(key)) {
      seen.add(key);
      params.push({
        name,
        in: 'query',
        required: 'unknown',
        provenance: {
          kind: 'inferred',
          filePath,
          line: routeLine,
          column: 0,
        },
      });
    }
  }

  // 5. Body decode & DTO bindings:
  // Check for json.NewDecoder(r.Body).Decode(&payload) or (Should)?Bind(JSON)?(&dto)
  const hasBodyDecode =
    /json\.NewDecoder\s*\([^)]*\.Body\)\.Decode\s*\(&?([A-Za-z_]\w*)/.test(body) ||
    /(?:Should)?Bind(?:JSON)?\s*\(&?([A-Za-z_]\w*)/.test(body) ||
    /render\.Bind\s*\([^,]+,\s*&?([A-Za-z_]\w*)/.test(body);

  if (hasBodyDecode) {
    // Try to find the bound variable name
    const boundVarMatch =
      body.match(/json\.NewDecoder\s*\([^)]*\.Body\)\.Decode\s*\(&?([A-Za-z_]\w*)/) ||
      body.match(/(?:Should)?Bind(?:JSON)?\s*\(&?([A-Za-z_]\w*)/) ||
      body.match(/render\.Bind\s*\([^,]+,\s*&?([A-Za-z_]\w*)/);

    const boundVar = boundVarMatch?.[1];
    let resolvedFields: GoField[] = [];

    if (boundVar) {
      // Check if boundVar is declared with a type: e.g. var dto UserDTO or dto := &UserDTO{}
      const typeMatch =
        body.match(new RegExp(`var\\s+${boundVar}\\s+([A-Za-z_]\\w*)`)) ||
        body.match(new RegExp(`${boundVar}\\s*:=\\s*(?:&|new\\()([A-Za-z_]\\w*)`));

      if (typeMatch?.[1]) {
        const typeName = typeMatch[1];
        resolvedFields = resolveStructHierarchy(typeName, allFiles);
      }
    }

    if (resolvedFields.length > 0) {
      const fieldParams = extractParamsFromStructFields(resolvedFields, filePath, routeLine, 'body');
      for (const fp of fieldParams) {
        const key = `${fp.in}:${fp.name}`;
        if (!seen.has(key)) {
          seen.add(key);
          params.push(fp);
        }
      }
    } else {
      // Anonymous struct or generic body payload, e.g. input-body fixture
      if (!seen.has('body:body')) {
        seen.add('body:body');
        params.push({
          name: 'body',
          in: 'body',
          required: 'unknown',
          provenance: {
            kind: 'inferred',
            filePath,
            line: routeLine,
            column: 0,
          },
        });
      }
    }
  }

  return params;
}
