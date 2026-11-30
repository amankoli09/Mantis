/**
 * Safe, lazy parsing facade shared by Python framework adapters.
 *
 * The full Tree-sitter WASM grammar binary was not present in this checkout.
 * This facade deliberately exposes only source and line information; adapters
 * remain responsible for conservative language extraction and never execute
 * scanned code. Keeping this boundary lets a bundled grammar replace the
 * fallback without changing adapter APIs.
 */
export interface ParsedSource {
  language: 'python';
  source: string;
  lines: string[];
  errors: Array<{ line: number; column: number; reason: string }>;
}

export function parseSource(language: 'python', source: string): ParsedSource {
  const errors: ParsedSource['errors'] = [];
  const stack: Array<{ char: string; line: number; column: number }> = [];
  let quote: string | undefined;
  let escaped = false;
  let line = 1;
  let column = 0;
  for (const char of source) {
    column++;
    if (char === '\n') { line++; column = 0; }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = undefined;
      continue;
    }
    if (char === '\"' || char === "'") { quote = char; continue; }
    if ('([{'.includes(char)) stack.push({ char, line, column });
    if (')]}'.includes(char)) {
      const opener = stack.pop();
      const expected = char === ')' ? '(' : char === ']' ? '[' : '{';
      if (!opener || opener.char !== expected) errors.push({ line, column, reason: `unexpected ${char}` });
    }
  }
  for (const opener of stack) errors.push({ line: opener.line, column: opener.column, reason: `unclosed ${opener.char}` });
  if (quote) errors.push({ line, column, reason: 'unterminated string' });
  return { language, source, lines: source.split('\n'), errors };
}
