/** Lazy, runtime-free Tree-sitter facade shared by non-JS adapters. */
import { Parser, Language, type Node as TreeSitterNode } from 'web-tree-sitter';
import { fileURLToPath, pathToFileURL } from 'node:url';

export type ParserLanguage = 'python' | 'java' | 'go' | 'c_sharp' | 'php' | 'ruby';
export type ParseDiagnostic = { code: 'MT-P001'; file: string; line: number; column: number; reason: string };

let initialized: Promise<void> | undefined;
const languages = new Map<ParserLanguage, Promise<Language>>();

async function language(kind: ParserLanguage): Promise<Language> {
  if (!initialized) initialized = Parser.init();
  await initialized;
  let loaded = languages.get(kind);
  if (!loaded) {
    // `import.meta.url` is correct for ESM, while bundled CJS output exposes
    // the asset relative to the generated module's __filename. Convert through
    // the URL helpers so Windows drive letters and URL escaping are handled.
    const moduleUrl = typeof __filename === 'string' ? pathToFileURL(__filename) : import.meta.url;
    const wasm = new URL(`./wasm/tree-sitter-${kind}.wasm`, moduleUrl);
    loaded = Language.load(fileURLToPath(wasm));
    languages.set(kind, loaded);
  }
  return loaded;
}

export class SyntaxNode {
  constructor(readonly raw: TreeSitterNode, readonly source: string) {}
  get type(): string { return this.raw.type; }
  get text(): string { return this.source.slice(this.raw.startIndex, this.raw.endIndex); }
  get line(): number { return this.raw.startPosition.row + 1; }
  get column(): number { return this.raw.startPosition.column + 1; }
  get children(): SyntaxNode[] { return this.raw.namedChildren.filter((child): child is TreeSitterNode => child !== null).map((child) => new SyntaxNode(child, this.source)); }
  get parent(): SyntaxNode | undefined { return this.raw.parent ? new SyntaxNode(this.raw.parent, this.source) : undefined; }
  childByFieldName(name: string): SyntaxNode | undefined { const child = this.raw.childForFieldName(name); return child ? new SyntaxNode(child, this.source) : undefined; }
  findAll(type: string): SyntaxNode[] { return this.descendantsOfType(type); }
  descendantsOfType(type: string): SyntaxNode[] {
    const found: SyntaxNode[] = []; const pending = [this.raw];
    while (pending.length) { const node = pending.pop()!; if (node.type === type) found.push(new SyntaxNode(node, this.source)); pending.push(...node.namedChildren.filter((child): child is TreeSitterNode => child !== null)); }
    return found;
  }
}

export type Call = { node: SyntaxNode; receiver?: string; name: string; arguments: SyntaxNode[] };
export class ParsedSource {
  constructor(readonly language: ParserLanguage, readonly file: string, readonly source: string, readonly root: SyntaxNode, readonly errors: ParseDiagnostic[]) {}
  decorators(): SyntaxNode[] { return this.root.descendantsOfType('decorator'); }
  functions(): SyntaxNode[] { return this.root.descendantsOfType(this.language === 'python' ? 'function_definition' : this.language === 'java' ? 'method_declaration' : 'function_declaration'); }
  classes(): SyntaxNode[] { return this.root.descendantsOfType(this.language === 'python' ? 'class_definition' : this.language === 'java' ? 'class_declaration' : 'type_declaration'); }
  assignments(): SyntaxNode[] { return this.root.descendantsOfType(this.language === 'python' ? 'assignment' : this.language === 'java' ? 'assignment_expression' : 'assignment_statement'); }
  imports(): SyntaxNode[] { return this.root.descendantsOfType(this.language === 'python' ? 'import_statement' : this.language === 'java' ? 'import_declaration' : 'import_declaration'); }
  calls(): Call[] {
    const type = this.language === 'python' ? 'call' : this.language === 'java' ? 'method_invocation' : 'call_expression';
    return this.root.descendantsOfType(type).map((node) => {
      const text = node.text; const head = text.slice(0, text.indexOf('(')).trim(); const dot = head.lastIndexOf('.');
      return { node, receiver: dot >= 0 ? head.slice(0, dot) : undefined, name: dot >= 0 ? head.slice(dot + 1) : head, arguments: node.children.filter((child) => !['identifier', 'attribute', 'field_access'].includes(child.type)) };
    });
  }
}

function diagnostics(node: TreeSitterNode, file: string, result: ParseDiagnostic[]): void {
  if (node.type === 'ERROR' || node.isMissing) result.push({ code: 'MT-P001', file, line: node.startPosition.row + 1, column: node.startPosition.column + 1, reason: node.isMissing ? 'missing syntax node' : 'syntax error' });
  for (const child of node.children) if (child) diagnostics(child, file, result);
}

export async function parseSource(kind: ParserLanguage, file: string, source: string): Promise<ParsedSource> {
  if (source.charCodeAt(0) === 0xfeff) source = source.slice(1);
  if (source.includes('\0')) return new ParsedSource(kind, file, source, new SyntaxNode((await parseTree(kind, '')).rootNode, source), [{ code: 'MT-P001', file, line: 1, column: 1, reason: 'non-UTF-8 or binary source' }]);
  if (source.length > 1_048_576) throw new Error(`Source exceeds parser limit: ${file}`);
  const tree = await parseTree(kind, source); const errors: ParseDiagnostic[] = []; diagnostics(tree.rootNode, file, errors);
  return new ParsedSource(kind, file, source, new SyntaxNode(tree.rootNode, source), errors);
}

async function parseTree(kind: ParserLanguage, source: string) {
  const grammar = await language(kind); const parser = new Parser(); parser.setLanguage(grammar);
  try { return parser.parse(source)!; } finally { parser.delete(); }
}

export function decodeStringLiteral(value: string, language: ParserLanguage): string | undefined {
  const text = value.trim();
  if (language === 'go' && text.startsWith('`') && text.endsWith('`')) return text.slice(1, -1);
  const match = text.match(/^(?:[rRbBfF]{0,2})?("""|'''|"|')([\s\S]*)\1$/);
  if (!match) return undefined;
  const raw = /^[rR]/.test(text); return raw ? match[2] : match[2]!.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\([\\'"])/g, '$1');
}
