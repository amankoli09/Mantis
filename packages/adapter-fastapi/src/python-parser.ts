/**
 * Pure static Python source parser and AST extractor for Mantis FastAPI engine.
 * Never executes, imports, or evals any user code.
 */

export interface PythonLocation {
  line: number;
  column: number;
}

export type MarkerKind = 'Query' | 'Path' | 'Header' | 'Cookie' | 'Body' | 'Form' | 'File' | 'Depends' | 'Security';

export interface PythonParam {
  name: string;
  typeAnnotation?: string;
  defaultValue?: string;
  hasDefault: boolean;
  isEllipsis: boolean;
  marker?: {
    kind: MarkerKind;
    rawArgs: string;
    convertUnderscores?: boolean;
    embed?: boolean;
    alias?: string;
    scopes?: string[];
    depTarget?: string;
    constraints?: Record<string, unknown>;
  };
}

export interface PythonDecorator {
  receiver: string;
  method: string;
  rawArgs: string;
  line: number;
}

export interface PythonFunction {
  name: string;
  isAsync: boolean;
  params: PythonParam[];
  returnType?: string;
  decorators: PythonDecorator[];
  line: number;
  body: string;
  raises: Array<{ exception: string; statusCode?: number; line: number }>;
}

export interface PythonField {
  name: string;
  typeAnnotation?: string;
  defaultValue?: string;
  alias?: string;
  constraints?: Record<string, unknown>;
  line: number;
}

export interface PythonClass {
  name: string;
  baseClasses: string[];
  fields: PythonField[];
  methods: PythonFunction[];
  line: number;
  isPydantic: boolean;
  hasConfig: boolean;
  modelConfig?: string;
}

export interface PythonAssignment {
  name: string;
  callName?: string;
  rawArgs?: string;
  line: number;
}

export interface PythonCall {
  receiver?: string;
  method: string;
  rawArgs: string;
  line: number;
}

export interface PythonImport {
  module: string;
  names: Array<{ imported: string; local: string }>;
  isFrom: boolean;
  line: number;
}

export interface PythonParsedFile {
  filePath: string;
  source: string;
  lines: string[];
  imports: PythonImport[];
  classes: Map<string, PythonClass>;
  functions: Map<string, PythonFunction>;
  assignments: PythonAssignment[];
  calls: PythonCall[];
  parseErrors: Array<{ line: number; column: number; reason: string }>;
}

export function lineOf(source: string, index: number): number {
  return source.slice(0, index).split('\n').length;
}

export function columnOf(source: string, index: number): number {
  const lastNewline = source.lastIndexOf('\n', index - 1);
  return lastNewline === -1 ? index : index - lastNewline - 1;
}

export function extractLiteralString(val: string | undefined): string | undefined {
  if (!val) return undefined;
  const trimmed = val.trim();
  const match = trimmed.match(/^(?:r|f|b)?(['"])(.*?)\1$/);
  if (match) return match[2];
  const tripleMatch = trimmed.match(/^(?:r|f|b)?(?:'''|""")(.*?)(?:'''|""")$/s);
  if (tripleMatch) return tripleMatch[1];
  return undefined;
}

export function extractKwarg(text: string, kwargName: string): string | undefined {
  const regex = new RegExp(`(?:^|[,\\s(])${kwargName}\\s*=\\s*([^,\\)]+)`);
  const match = text.match(regex);
  return match?.[1]?.trim();
}

/**
 * Splits parameter list respecting nested parentheses, brackets, and quotes.
 */
export function extractBalancedParens(str: string, openIndex: number): string | null {
  let depth = 0;
  let inString: string | null = null;
  for (let i = openIndex; i < str.length; i++) {
    const char = str[i]!;
    if (inString) {
      if (char === inString) inString = null;
      continue;
    }
    if (char === '"' || char === "'") {
      inString = char;
      continue;
    }
    if (char === '(') depth++;
    else if (char === ')') {
      depth--;
      if (depth === 0) return str.slice(openIndex + 1, i);
    }
  }
  return null;
}

export function splitArguments(argsStr: string): string[] {
  const parts: string[] = [];
  let current = '';
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let inString: string | null = null;
  let isEscaped = false;

  for (let i = 0; i < argsStr.length; i++) {
    const char = argsStr[i]!;

    if (inString) {
      current += char;
      if (isEscaped) {
        isEscaped = false;
      } else if (char === '\\') {
        isEscaped = true;
      } else if (char === inString) {
        inString = null;
      }
      continue;
    }

    if (char === '"' || char === "'") {
      inString = char;
      current += char;
      continue;
    }

    if (char === '(') {
      parenDepth++;
    } else if (char === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
    } else if (char === '[') {
      bracketDepth++;
    } else if (char === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
    } else if (char === '{') {
      braceDepth++;
    } else if (char === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
    }

    if (char === ',' && parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }

  if (current.trim()) {
    parts.push(current.trim());
  }

  return parts;
}

function parseConstraints(raw: string): Record<string, unknown> {
  const constraints: Record<string, unknown> = {};
  const constraintKeys = ['gt', 'ge', 'lt', 'le', 'min_length', 'max_length', 'pattern', 'regex'];
  for (const key of constraintKeys) {
    const val = extractKwarg(raw, key);
    if (val !== undefined) {
      const num = Number(val);
      if (!isNaN(num)) {
        constraints[key] = num;
      } else {
        const str = extractLiteralString(val);
        constraints[key] = str ?? val;
      }
    }
  }
  return constraints;
}

export function parseParam(rawParam: string): PythonParam | null {
  const trimmed = rawParam.trim();
  if (!trimmed || trimmed === '*' || trimmed === '/') return null;

  // param: Type = default
  const colonIdx = trimmed.indexOf(':');
  const equalIdx = trimmed.indexOf('=');

  let name = '';
  let typeAnnotation: string | undefined;
  let defaultValue: string | undefined;

  if (colonIdx !== -1 && (equalIdx === -1 || colonIdx < equalIdx)) {
    name = trimmed.slice(0, colonIdx).trim();
    if (equalIdx !== -1) {
      typeAnnotation = trimmed.slice(colonIdx + 1, equalIdx).trim();
      defaultValue = trimmed.slice(equalIdx + 1).trim();
    } else {
      typeAnnotation = trimmed.slice(colonIdx + 1).trim();
    }
  } else if (equalIdx !== -1) {
    name = trimmed.slice(0, equalIdx).trim();
    defaultValue = trimmed.slice(equalIdx + 1).trim();
  } else {
    name = trimmed;
  }

  // Handle Annotated[Type, Marker(...)]
  let marker: PythonParam['marker'] = undefined;
  if (typeAnnotation && typeAnnotation.startsWith('Annotated[')) {
    const inside = typeAnnotation.slice(10, typeAnnotation.endsWith(']') ? -1 : undefined);
    const parts = splitArguments(inside);
    if (parts.length >= 2) {
      typeAnnotation = parts[0]?.trim();
      const markerPart = parts[1]?.trim();
      if (markerPart) {
        marker = extractMarker(markerPart);
      }
    }
  }

  if (!marker && defaultValue) {
    marker = extractMarker(defaultValue);
  }

  const isEllipsis = defaultValue === '...' || defaultValue === 'Ellipsis' || marker?.rawArgs.trim() === '...';
  const hasDefault = defaultValue !== undefined && !isEllipsis;

  return {
    name,
    typeAnnotation,
    defaultValue,
    hasDefault,
    isEllipsis,
    marker,
  };
}

function extractMarker(expr: string): PythonParam['marker'] | undefined {
  const match = expr.match(/\b(Query|Path|Header|Cookie|Body|Form|File|Depends|Security)\s*\(([\s\S]*)\)/);
  if (!match) return undefined;

  const kind = match[1] as MarkerKind;
  const rawArgs = match[2] ?? '';

  let convertUnderscores: boolean | undefined = undefined;
  if (kind === 'Header') {
    const cu = extractKwarg(rawArgs, 'convert_underscores');
    if (cu === 'False') convertUnderscores = false;
    else if (cu === 'True') convertUnderscores = true;
    else convertUnderscores = undefined;
  }

  const embedKw = extractKwarg(rawArgs, 'embed');
  const embed = embedKw === 'True';

  const aliasKw = extractKwarg(rawArgs, 'alias');
  const alias = extractLiteralString(aliasKw);

  let depTarget: string | undefined = undefined;
  let scopes: string[] | undefined = undefined;

  if (kind === 'Depends' || kind === 'Security') {
    const firstArg = splitArguments(rawArgs)[0]?.trim();
    depTarget = firstArg ? firstArg.replace(/\(\)$/, '') : undefined;
    const scopesKw = extractKwarg(rawArgs, 'scopes');
    if (scopesKw) {
      const scopeMatches = [...scopesKw.matchAll(/["']([^"']+)["']/g)].map((m) => m[1]!);
      if (scopeMatches.length) scopes = scopeMatches;
    }
  }

  const constraints = parseConstraints(rawArgs);

  return {
    kind,
    rawArgs,
    convertUnderscores,
    embed,
    alias,
    scopes,
    depTarget,
    constraints: Object.keys(constraints).length ? constraints : undefined,
  };
}

export function parsePythonFile(filePath: string, source: string): PythonParsedFile {
  const lines = source.split('\n');
  const imports: PythonImport[] = [];
  const classes = new Map<string, PythonClass>();
  const functions = new Map<string, PythonFunction>();
  const assignments: PythonAssignment[] = [];
  const calls: PythonCall[] = [];
  const parseErrors: Array<{ line: number; column: number; reason: string }> = [];

  // 1. Basic syntax / parenthesis balancing check
  let parenCount = 0;
  let bracketCount = 0;
  let braceCount = 0;
  let inString: string | null = null;
  let isEscaped = false;

  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (inString) {
      if (isEscaped) isEscaped = false;
      else if (char === '\\') isEscaped = true;
      else if (char === inString) inString = null;
      continue;
    }
    if (char === '"' || char === "'") {
      if (source.slice(i, i + 3) === '"""' || source.slice(i, i + 3) === "'''") {
        inString = source.slice(i, i + 3);
        i += 2;
      } else {
        inString = char;
      }
      continue;
    }
    if (char === '#') {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (char === '(') parenCount++;
    else if (char === ')') parenCount--;
    else if (char === '[') bracketCount++;
    else if (char === ']') bracketCount--;
    else if (char === '{') braceCount++;
    else if (char === '}') braceCount--;
  }

  if (parenCount !== 0 || bracketCount !== 0 || braceCount !== 0) {
    parseErrors.push({
      line: 1,
      column: 0,
      reason: `Unbalanced delimiters in ${filePath}: parentheses=${parenCount}, brackets=${bracketCount}, braces=${braceCount}`,
    });
  }

  // Check for Python 2 style syntax errors (e.g. print "...")
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx]!;
    if (/^\s*print\s+["'][^"']+["']\s*$/.test(line)) {
      parseErrors.push({
        line: lineIdx + 1,
        column: 0,
        reason: 'Missing parentheses in call to \'print\'. Did you mean print(...) (Python 2 syntax not supported)',
      });
    }
  }

  // 2. Parse imports
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]!;
    const fromMatch = line.match(/^\s*from\s+([.\w]+)\s+import\s+(.+)$/);
    if (fromMatch) {
      const module = fromMatch[1]!;
      const namesStr = fromMatch[2]!;
      const names: Array<{ imported: string; local: string }> = [];
      for (const token of splitArguments(namesStr)) {
        const [imported, local] = token.trim().split(/\s+as\s+/);
        if (imported) {
          names.push({ imported, local: local ?? imported });
        }
      }
      imports.push({ module, names, isFrom: true, line: idx + 1 });
      continue;
    }

    const importMatch = line.match(/^\s*import\s+(.+)$/);
    if (importMatch) {
      for (const token of splitArguments(importMatch[1]!)) {
        const [mod, alias] = token.trim().split(/\s+as\s+/);
        if (mod) {
          imports.push({
            module: mod,
            names: [{ imported: mod, local: alias ?? mod }],
            isFrom: false,
            line: idx + 1,
          });
        }
      }
    }
  }

  // 3. Parse assignments: x = FastAPI(...), y = APIRouter(...)
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]!;
    const assignMatch = line.match(/^(\s*)([A-Za-z_]\w*)\s*=\s*([A-Za-z_]\w*)\s*\(([\s\S]*?)\)/);
    if (assignMatch) {
      assignments.push({
        name: assignMatch[2]!,
        callName: assignMatch[3]!,
        rawArgs: assignMatch[4]!,
        line: idx + 1,
      });
    }
  }

  // 4. Parse calls (e.g. app.include_router(...), app.mount(...), app.add_api_route(...))
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]!;
    const callMatch = line.match(/^(\s*)(?:([A-Za-z_]\w*)\.)?([A-Za-z_]\w*)\s*\(([\s\S]*?)\)/);
    if (callMatch && !line.trim().startsWith('def ') && !line.trim().startsWith('class ') && !line.trim().startsWith('@')) {
      calls.push({
        receiver: callMatch[2],
        method: callMatch[3]!,
        rawArgs: callMatch[4]!,
        line: idx + 1,
      });
    }
  }

  // 5. Parse classes (Pydantic models, dependencies)
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]!;
    const classMatch = line.match(/^(\s*)class\s+([A-Za-z_]\w*)(?:\(([^)]*)\))?:/);
    if (classMatch) {
      const indent = classMatch[1]!.length;
      const name = classMatch[2]!;
      const baseStr = classMatch[3] ?? '';
      const baseClasses = splitArguments(baseStr).map((b) => b.trim()).filter(Boolean);

      const fields: PythonField[] = [];
      const methods: PythonFunction[] = [];
      const isPydantic = baseClasses.some((b) => /BaseModel|RootModel/.test(b));
      let hasConfig = false;
      let modelConfig: string | undefined = undefined;

      // Scan class body
      let lineCursor = idx + 1;
      while (lineCursor < lines.length) {
        const bodyLine = lines[lineCursor]!;
        if (!bodyLine.trim()) {
          lineCursor++;
          continue;
        }
        const bodyIndent = bodyLine.match(/^\s*/)?.[0].length ?? 0;
        if (bodyIndent <= indent) break;

        // Class-level fields: name: str = ...
        const fieldMatch = bodyLine.match(/^\s*([A-Za-z_]\w*)\s*:\s*([^=]+)(?:=\s*([\s\S]+))?$/);
        if (fieldMatch) {
          const fieldName = fieldMatch[1]!;
          const typeAnn = fieldMatch[2]?.trim();
          const defVal = fieldMatch[3]?.trim();
          let alias: string | undefined = undefined;
          let constraints: Record<string, unknown> | undefined = undefined;

          if (defVal) {
            const aliasKw = extractKwarg(defVal, 'alias');
            alias = extractLiteralString(aliasKw);
            const c = parseConstraints(defVal);
            if (Object.keys(c).length) constraints = c;
          }

          fields.push({
            name: fieldName,
            typeAnnotation: typeAnn,
            defaultValue: defVal,
            alias,
            constraints,
            line: lineCursor + 1,
          });
        }

        if (/class\s+Config\s*:/.test(bodyLine)) hasConfig = true;
        if (/model_config\s*=/.test(bodyLine)) modelConfig = bodyLine.split('=')[1]?.trim();

        // Class methods (e.g. def __init__(self, ...))
        const defMatch = bodyLine.match(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/);
        if (defMatch) {
          const methodName = defMatch[1]!;
          const parenIdx = bodyLine.indexOf('(', defMatch[0].length - 1);
          const paramsStr = extractBalancedParens(bodyLine, parenIdx) ?? '';
          const retType = bodyLine.slice(parenIdx + paramsStr.length + 2).match(/->\s*([^:]+)/)?.[1]?.trim();
          const params = splitArguments(paramsStr).map(parseParam).filter((p): p is PythonParam => p !== null);

          methods.push({
            name: methodName,
            isAsync: bodyLine.includes('async def'),
            params,
            returnType: retType,
            decorators: [],
            line: lineCursor + 1,
            body: '',
            raises: [],
          });
        }

        lineCursor++;
      }

      classes.set(name, {
        name,
        baseClasses,
        fields,
        methods,
        line: idx + 1,
        isPydantic,
        hasConfig,
        modelConfig,
      });
    }
  }

  // 6. Parse functions with decorators
  for (let idx = 0; idx < lines.length; idx++) {
    // Check if this line is a function definition or preceded by decorators
    let decCursor = idx;
    const decorators: PythonDecorator[] = [];

    while (decCursor < lines.length && lines[decCursor]!.trim().startsWith('@')) {
      const decLine = lines[decCursor]!.trim();
      const decMatch = decLine.match(/^@([A-Za-z_]\w*)(?:\.([A-Za-z_]\w*))?(?:\(([\s\S]*)\))?$/);
      if (decMatch) {
        decorators.push({
          receiver: decMatch[1]!,
          method: decMatch[2] ?? '',
          rawArgs: decMatch[3] ?? '',
          line: decCursor + 1,
        });
      }
      decCursor++;
    }

    if (decCursor < lines.length) {
      const defLine = lines[decCursor]!;
      const defMatch = defLine.match(/^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/);
      if (defMatch) {
        const indent = defMatch[1]!.length;
        const fnName = defMatch[2]!;
        const parenIdx = defLine.indexOf('(', defMatch[0].length - 1);
        const paramsStr = extractBalancedParens(defLine, parenIdx) ?? '';
        const returnType = defLine.slice(parenIdx + paramsStr.length + 2).match(/->\s*([^:]+)/)?.[1]?.trim();
        const params = splitArguments(paramsStr).map(parseParam).filter((p): p is PythonParam => p !== null);

        // Gather body and raises
        const bodyLines: string[] = [];
        const raises: PythonFunction['raises'] = [];
        let bodyCursor = decCursor + 1;

        while (bodyCursor < lines.length) {
          const bl = lines[bodyCursor]!;
          if (!bl.trim()) {
            bodyLines.push(bl);
            bodyCursor++;
            continue;
          }
          const blIndent = bl.match(/^\s*/)?.[0].length ?? 0;
          if (blIndent <= indent && !bl.trimStart().startsWith('@')) break;

          bodyLines.push(bl);

          // Check raises
          const raiseMatch = bl.match(/raise\s+(?:HTTPException\s*\(([\s\S]*?)\)|([A-Za-z_]\w*))/);
          if (raiseMatch) {
            const rawArgs = raiseMatch[1];
            let statusCode: number | undefined = undefined;
            if (rawArgs) {
              const statusKw = extractKwarg(rawArgs, 'status_code') ?? splitArguments(rawArgs)[0]?.trim();
              const num = Number(statusKw);
              if (!isNaN(num)) statusCode = num;
            }
            raises.push({
              exception: raiseMatch[2] ?? 'HTTPException',
              statusCode,
              line: bodyCursor + 1,
            });
          }

          bodyCursor++;
        }

        functions.set(fnName, {
          name: fnName,
          isAsync: defLine.includes('async def'),
          params,
          returnType,
          decorators,
          line: decCursor + 1,
          body: bodyLines.join('\n'),
          raises,
        });

        idx = bodyCursor - 1;
      }
    }
  }

  return {
    filePath,
    source,
    lines,
    imports,
    classes,
    functions,
    assignments,
    calls,
    parseErrors,
  };
}
