/**
 * Static Python source parser and AST extractor for Mantis Flask engine.
 * Never executes, imports, or evaluates any user code.
 */

export interface PythonDecorator {
  receiver: string;
  method: string;
  rawArgs: string;
  line: number;
  text: string;
}

export interface PythonParam {
  name: string;
  typeAnnotation?: string;
  defaultValue?: string;
}

export interface PythonFunction {
  name: string;
  isAsync: boolean;
  params: PythonParam[];
  returnType?: string;
  decorators: PythonDecorator[];
  line: number;
  body: string;
  raw: string;
}

export interface PythonClassField {
  name: string;
  typeAnnotation?: string;
  defaultValue?: string;
  rawArgs?: string;
  line: number;
}

export interface PythonClass {
  name: string;
  baseClasses: string[];
  fields: PythonClassField[];
  methods: PythonFunction[];
  attributes: Map<string, string>;
  line: number;
  raw: string;
}

export interface PythonAssignment {
  name: string;
  callReceiver?: string;
  callName?: string;
  rawArgs?: string;
  rawValue?: string;
  line: number;
}

export interface PythonCall {
  receiver?: string;
  method: string;
  rawArgs: string;
  line: number;
}

export interface PythonParsedFile {
  filePath: string;
  source: string;
  lines: string[];
  imports: Array<{ module: string; names: string[]; line: number }>;
  classes: Map<string, PythonClass>;
  functions: Map<string, PythonFunction>;
  assignments: PythonAssignment[];
  calls: PythonCall[];
  parseErrors: Array<{ reason: string; line: number; column: number }>;
}

export function lineOf(source: string, index: number): number {
  return source.slice(0, index).split('\n').length;
}

export function decodeStringLiteral(text: string): string | undefined {
  const trimmed = text.trim();
  const match = trimmed.match(/^(?:[rRbBfF]{0,2})?("""|'''|"|')([\s\S]*)\1$/);
  if (!match) return undefined;
  const raw = /^[rR]/.test(trimmed);
  return raw ? match[2] : match[2]!.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\([\\'"])/g, '$1');
}

export function splitArguments(rawArgs: string): string[] {
  const args: string[] = [];
  let current = '';
  let depth = 0;
  let inQuote: string | null = null;
  let escape = false;

  for (let i = 0; i < rawArgs.length; i++) {
    const char = rawArgs[i]!;

    if (escape) {
      current += char;
      escape = false;
      continue;
    }
    if (char === '\\') {
      current += char;
      escape = true;
      continue;
    }
    if (inQuote) {
      current += char;
      if (char === inQuote) inQuote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      inQuote = char;
      current += char;
      continue;
    }
    if (char === '(' || char === '[' || char === '{') {
      depth++;
      current += char;
      continue;
    }
    if (char === ')' || char === ']' || char === '}') {
      depth--;
      current += char;
      continue;
    }
    if (char === ',' && depth === 0) {
      if (current.trim()) args.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim()) args.push(current.trim());
  return args;
}

export function extractKwarg(rawArgs: string, kwargName: string): string | undefined {
  const args = splitArguments(rawArgs);
  for (const arg of args) {
    const eqIdx = arg.indexOf('=');
    if (eqIdx !== -1) {
      const key = arg.slice(0, eqIdx).trim();
      if (key === kwargName) {
        return arg.slice(eqIdx + 1).trim();
      }
    }
  }
  return undefined;
}

export function parsePythonFile(filePath: string, source: string): PythonParsedFile {
  const lines = source.split('\n');
  const imports: Array<{ module: string; names: string[]; line: number }> = [];
  const classes = new Map<string, PythonClass>();
  const functions = new Map<string, PythonFunction>();
  const assignments: PythonAssignment[] = [];
  const calls: PythonCall[] = [];
  const parseErrors: Array<{ reason: string; line: number; column: number }> = [];

  // 1. Extract imports
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fromMatch = line.match(/^\s*from\s+([A-Za-z0-9_.]+)\s+import\s+([A-Za-z0-9_,\s*]+)/);
    if (fromMatch) {
      const module = fromMatch[1]!;
      const names = fromMatch[2]!.split(',').map((s) => s.trim()).filter(Boolean);
      imports.push({ module, names, line: i + 1 });
      continue;
    }
    const importMatch = line.match(/^\s*import\s+([A-Za-z0-9_.,\s]+)/);
    if (importMatch) {
      const names = importMatch[1]!.split(',').map((s) => s.trim()).filter(Boolean);
      imports.push({ module: names[0] ?? '', names, line: i + 1 });
    }
  }

  // 2. Extract assignments and calls (handle semicolon-separated statements)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const stmts = line.includes(';') ? line.split(';').map((s) => s.trim()) : [line];
    for (const stmt of stmts) {
      // e.g. bp = Blueprint('bp', __name__, url_prefix='/api')
      const assignCallMatch = stmt.match(/^\s*([A-Za-z_]\w*)\s*=\s*([A-Za-z_][\w.]*)\s*\(([\s\S]*?)\)\s*$/);
      if (assignCallMatch) {
        const name = assignCallMatch[1]!;
        const fullCall = assignCallMatch[2]!;
        const rawArgs = assignCallMatch[3]!;
        const dot = fullCall.lastIndexOf('.');
        assignments.push({
          name,
          callReceiver: dot >= 0 ? fullCall.slice(0, dot) : undefined,
          callName: dot >= 0 ? fullCall.slice(dot + 1) : fullCall,
          rawArgs,
          rawValue: `${fullCall}(${rawArgs})`,
          line: i + 1,
        });
        continue;
      }
      // simple assignment e.g. PATH = '/x'
      const simpleAssign = stmt.match(/^\s*([A-Za-z_]\w*)\s*=\s*(.+)$/);
      if (simpleAssign) {
        assignments.push({
          name: simpleAssign[1]!,
          rawValue: simpleAssign[2]!.trim(),
          line: i + 1,
        });
      }

      // Top-level / method calls e.g. app.add_url_rule(...) or app.register_blueprint(...)
      const callMatch = stmt.match(/^\s*(?:([A-Za-z_][\w.]*)\.)?([A-Za-z_]\w*)\s*\(([\s\S]*?)\)\s*$/);
      if (callMatch && !stmt.trimStart().startsWith('def ') && !stmt.trimStart().startsWith('class ')) {
        calls.push({
          receiver: callMatch[1],
          method: callMatch[2]!,
          rawArgs: callMatch[3]!,
          line: i + 1,
        });
      }
    }
  }

  // 3. Scan classes and functions with proper decorator ordering
  let idx = 0;
  while (idx < lines.length) {
    const line = lines[idx]!;
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith('#')) {
      idx++;
      continue;
    }

    // Check decorator block start
    if (trimmed.startsWith('@')) {
      const decCursor = idx;
      const decorators: PythonDecorator[] = [];

      while (idx < lines.length && lines[idx]!.trim().startsWith('@')) {
        const decLine = lines[idx]!.trim();
        const decMatch = decLine.match(/^@([A-Za-z_][\w.]*)(?:\(([\s\S]*)\))?$/);
        if (decMatch) {
          const fullPath = decMatch[1]!;
          const rawArgs = decMatch[2] ?? '';
          const dot = fullPath.lastIndexOf('.');
          decorators.push({
            receiver: dot >= 0 ? fullPath.slice(0, dot) : '',
            method: dot >= 0 ? fullPath.slice(dot + 1) : fullPath,
            rawArgs,
            line: idx + 1,
            text: decLine,
          });
        }
        idx++;
      }

      if (idx >= lines.length) break;

      const defLine = lines[idx]!.trim();
      const fnMatch = defLine.match(/^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([\s\S]*?)\)(?:\s*->\s*([^:]+))?:\s*(.*)$/);
      if (fnMatch) {
        const fnName = fnMatch[1]!;
        const rawParams = fnMatch[2]!;
        const returnType = fnMatch[3]?.trim();
        const inlineBody = fnMatch[4]?.trim();
        const indent = lines[idx]!.match(/^\s*/)?.[0].length ?? 0;

        // Parse parameters
        const params: PythonParam[] = splitArguments(rawParams).map((p) => {
          const eqIdx = p.indexOf('=');
          const colonIdx = p.indexOf(':');
          let name = p;
          let typeAnnotation: string | undefined;
          let defaultValue: string | undefined;

          if (colonIdx !== -1 && (eqIdx === -1 || colonIdx < eqIdx)) {
            name = p.slice(0, colonIdx).trim();
            if (eqIdx !== -1) {
              typeAnnotation = p.slice(colonIdx + 1, eqIdx).trim();
              defaultValue = p.slice(eqIdx + 1).trim();
            } else {
              typeAnnotation = p.slice(colonIdx + 1).trim();
            }
          } else if (eqIdx !== -1) {
            name = p.slice(0, eqIdx).trim();
            defaultValue = p.slice(eqIdx + 1).trim();
          }
          return { name, typeAnnotation, defaultValue };
        });

        // Capture function body
        let bodyCursor = idx + 1;
        const bodyLines: string[] = [];
        if (inlineBody) bodyLines.push(inlineBody);
        while (bodyCursor < lines.length) {
          const bl = lines[bodyCursor]!;
          if (!bl.trim()) {
            bodyLines.push(bl);
            bodyCursor++;
            continue;
          }
          const blIndent = bl.match(/^\s*/)?.[0].length ?? 0;
          if (blIndent <= indent) break;
          bodyLines.push(bl);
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
          raw: lines.slice(decCursor, bodyCursor).join('\n'),
        });

        idx = bodyCursor;
        continue;
      }
    }

    // Function definition without decorators
    const fnMatch = trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([\s\S]*?)\)(?:\s*->\s*([^:]+))?:\s*(.*)$/);
    if (fnMatch) {
      const fnName = fnMatch[1]!;
      const rawParams = fnMatch[2]!;
      const returnType = fnMatch[3]?.trim();
      const inlineBody = fnMatch[4]?.trim();
      const indent = line.match(/^\s*/)?.[0].length ?? 0;

      const params: PythonParam[] = splitArguments(rawParams).map((p) => {
        const eqIdx = p.indexOf('=');
        const colonIdx = p.indexOf(':');
        let name = p;
        let typeAnnotation: string | undefined;
        let defaultValue: string | undefined;

        if (colonIdx !== -1 && (eqIdx === -1 || colonIdx < eqIdx)) {
          name = p.slice(0, colonIdx).trim();
          if (eqIdx !== -1) {
            typeAnnotation = p.slice(colonIdx + 1, eqIdx).trim();
            defaultValue = p.slice(eqIdx + 1).trim();
          } else {
            typeAnnotation = p.slice(colonIdx + 1).trim();
          }
        } else if (eqIdx !== -1) {
          name = p.slice(0, eqIdx).trim();
          defaultValue = p.slice(eqIdx + 1).trim();
        }
        return { name, typeAnnotation, defaultValue };
      });

      let bodyCursor = idx + 1;
      const bodyLines: string[] = [];
      if (inlineBody) bodyLines.push(inlineBody);
      while (bodyCursor < lines.length) {
        const bl = lines[bodyCursor]!;
        if (!bl.trim()) {
          bodyLines.push(bl);
          bodyCursor++;
          continue;
        }
        const blIndent = bl.match(/^\s*/)?.[0].length ?? 0;
        if (blIndent <= indent) break;
        bodyLines.push(bl);
        bodyCursor++;
      }

      functions.set(fnName, {
        name: fnName,
        isAsync: trimmed.startsWith('async def'),
        params,
        returnType,
        decorators: [],
        line: idx + 1,
        body: bodyLines.join('\n'),
        raw: lines.slice(idx, bodyCursor).join('\n'),
      });

      idx = bodyCursor;
      continue;
    }

    // Class definition e.g. class UserAPI(MethodView):
    const classMatch = trimmed.match(/^class\s+([A-Za-z_]\w*)(?:\(([\s\S]*?)\))?:\s*(.*)$/);
    if (classMatch) {
      const className = classMatch[1]!;
      const baseClasses = classMatch[2]
        ? classMatch[2].split(',').map((s) => s.trim()).filter(Boolean)
        : [];
      const inlineClassBody = classMatch[3]?.trim();
      const indent = line.match(/^\s*/)?.[0].length ?? 0;

      let bodyCursor = idx + 1;
      const classLines: string[] = [];
      const fields: PythonClassField[] = [];
      const classMethods: PythonFunction[] = [];
      const attributes = new Map<string, string>();

      const processClassStmt = (clTrimmed: string, lineNum: number) => {
        // Check class attribute e.g. decorators = [login_required] or methods = ['GET', 'POST']
        const attrMatch = clTrimmed.match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/);
        if (attrMatch) {
          attributes.set(attrMatch[1]!, attrMatch[2]!.trim());

          // Field with schema call: name = fields.Str(required=True)
          const fieldCall = clTrimmed.match(/^([A-Za-z_]\w*)\s*=\s*([A-Za-z_][\w.]*)\s*\(([\s\S]*?)\)\s*$/);
          if (fieldCall) {
            fields.push({
              name: fieldCall[1]!,
              typeAnnotation: fieldCall[2],
              rawArgs: fieldCall[3],
              line: lineNum,
            });
          }
        }

        // Field with type annotation e.g. name: str or name: str = 'default'
        const typeField = clTrimmed.match(/^([A-Za-z_]\w*)\s*:\s*([^=]+)(?:=\s*(.+))?$/);
        if (typeField && !clTrimmed.startsWith('def ')) {
          fields.push({
            name: typeField[1]!,
            typeAnnotation: typeField[2]?.trim(),
            defaultValue: typeField[3]?.trim(),
            line: lineNum,
          });
        }
      };

      if (inlineClassBody) {
        classLines.push(inlineClassBody);
        for (const stmt of inlineClassBody.split(';').map((s) => s.trim()).filter(Boolean)) {
          processClassStmt(stmt, idx + 1);
        }
      }

      while (bodyCursor < lines.length) {
        const cl = lines[bodyCursor]!;
        if (!cl.trim()) {
          classLines.push(cl);
          bodyCursor++;
          continue;
        }
        const clIndent = cl.match(/^\s*/)?.[0].length ?? 0;
        if (clIndent <= indent) break;

        classLines.push(cl);
        const clTrimmed = cl.trim();
        processClassStmt(clTrimmed, bodyCursor + 1);

        // Method definition e.g. def get(self): ...
        const methodMatch = clTrimmed.match(/^def\s+([A-Za-z_]\w*)\s*\(([\s\S]*?)\):\s*(.*)$/);
        if (methodMatch) {
          const methodName = methodMatch[1]!;
          const rawParams = methodMatch[2]!;
          const inlineMethodBody = methodMatch[3]?.trim();
          const methodIndent = clIndent;

          let methodCursor = bodyCursor + 1;
          const methodBody: string[] = [];
          if (inlineMethodBody) methodBody.push(inlineMethodBody);
          while (methodCursor < lines.length) {
            const ml = lines[methodCursor]!;
            if (!ml.trim()) {
              methodBody.push(ml);
              methodCursor++;
              continue;
            }
            const mlIndent = ml.match(/^\s*/)?.[0].length ?? 0;
            if (mlIndent <= methodIndent) break;
            methodBody.push(ml);
            methodCursor++;
          }

          classMethods.push({
            name: methodName,
            isAsync: false,
            params: splitArguments(rawParams).map((p) => ({ name: p.split(':')[0]!.split('=')[0]!.trim() })),
            decorators: [],
            line: bodyCursor + 1,
            body: methodBody.join('\n'),
            raw: lines.slice(bodyCursor, methodCursor).join('\n'),
          });
        }

        bodyCursor++;
      }

      classes.set(className, {
        name: className,
        baseClasses,
        fields,
        methods: classMethods,
        attributes,
        line: idx + 1,
        raw: lines.slice(idx, bodyCursor).join('\n'),
      });

      idx = bodyCursor;
      continue;
    }

    idx++;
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
