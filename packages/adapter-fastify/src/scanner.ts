import { applyRouteGenerics } from './route-generics.js';
import { applyEffectEvidence } from './effect-evidence.js';
import { applyHookEvidence } from './hook-evidence.js';
import { extractRequestInputs } from './request-inputs.js';
import { applyRouteSchema } from './schema-extractor.js';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parseBounded } from './bounded-parser.js';
import traverseModule, { type Binding, type NodePath, type TraverseOptions } from '@babel/traverse';
import type { CallExpression, File, Node, ObjectExpression } from '@babel/types';
import { CONFIG_FILE_BYTES, MAX_INPUT_DEPTH, readBoundedFile, createDiagnostic, generateEndpointId, sortEndpoints, type ApiModel, type Diagnostic, type Endpoint, type HttpMethod } from '@mantis/core';

type TraverseFn = (parent: Node | Node[], options?: TraverseOptions) => void;
const traverse: TraverseFn = typeof traverseModule === 'function' ? traverseModule as unknown as TraverseFn : (traverseModule as unknown as { default: TraverseFn }).default;
const methods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']);
type Route = { endpoint: Endpoint; headEnabled: boolean };
type ParsedFile = { file: string; source: string; display: string; ast: File };
type ImportedPlugin = { target: string; exportName: string; prefix: string; headEnabled: boolean | undefined; mounts: Array<{ filePath: string; line: number }>; ancestors: string[]; dynamicPrefix?: boolean; conditionalMount?: boolean };
type TsPaths = { baseUrl: string; paths: Record<string, string[]> };
export type FastifyScanBudget = { maxFiles?: number; maxSourceBytes?: number; deadlineMs?: number; now?: () => number };
const DEFAULT_PROJECT_FILE_BUDGET = 2_000;
const DEFAULT_PROJECT_SOURCE_BUDGET = 20 * 1024 * 1024;
const DEFAULT_PROJECT_DEADLINE_MS = 30_000;

// Restrict resolution to discovered files inside the project. Ambiguous or
// unsupported imports remain subject to the existing incomplete-scan warning.
function relativeImportTarget(importer: string, specifier: string, files: Set<string>, tsPaths?: TsPaths): string | undefined {
  if (!specifier.startsWith('.')) {
    if (!tsPaths) return undefined;
    const patterns = Object.keys(tsPaths.paths).sort((a, b) => b.replace('*', '').length - a.replace('*', '').length);
    for (const pattern of patterns) {
      const star = pattern.indexOf('*');
      const prefix = star < 0 ? pattern : pattern.slice(0, star);
      const suffix = star < 0 ? '' : pattern.slice(star + 1);
      if (star < 0 ? specifier !== pattern : !specifier.startsWith(prefix) || !specifier.endsWith(suffix) || specifier.length < prefix.length + suffix.length) continue;
      const capture = star < 0 ? '' : specifier.slice(prefix.length, specifier.length - suffix.length);
      const targets = tsPaths.paths[pattern];
      if (!Array.isArray(targets)) return undefined;
      for (const target of targets) {
        if (typeof target !== 'string' || path.posix.isAbsolute(target)) continue;
        const mapped = path.posix.join(tsPaths.baseUrl, target.replace('*', capture));
        const result = relativeImportTarget('root.ts', `./${mapped}`, files);
        if (result) return result;
      }
      return undefined;
    }
    return undefined;
  }
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(importer), specifier));
  if (base === '..' || base.startsWith('../') || path.posix.isAbsolute(base)) return undefined;
  const extensions = ['.js', '.cjs', '.mjs', '.ts', '.cts', '.mts'];
  const sibling = base.endsWith('.mjs') ? `${base.slice(0, -4)}.mts` : base.endsWith('.cjs') ? `${base.slice(0, -4)}.cts` : base.endsWith('.js') ? `${base.slice(0, -3)}.ts` : undefined;
  const candidates = [base, ...(sibling ? [sibling] : []), ...extensions.map(ext => base + ext), ...extensions.map(ext => `${base}/index${ext}`)];
  return candidates.find(candidate => files.has(candidate));
}

function collectImportedPlugins(records: ParsedFile[], diagnostics: Diagnostic[], tsPaths?: TsPaths): Map<string, ImportedPlugin[]> {
  const files = new Set(records.map(record => record.file.split(path.sep).join('/')));
  const recordsByFile = new Map(records.map(record => [record.file.split(path.sep).join('/'), record]));
  function followReexports(target: string, exportName: string): { target: string; exportName: string } | undefined {
    const visited = new Set<string>();
    while (true) {
      const key = `${target}:${exportName}`;
      if (visited.has(key)) return undefined;
      visited.add(key);
      const record = recordsByFile.get(target);
      if (!record) return undefined;
      const matches: Array<{ target: string; exportName: string }> = [];
      for (const statement of record.ast.program.body) {
        if (statement.type !== 'ExportNamedDeclaration' || !statement.source || statement.exportKind === 'type') continue;
        for (const specifier of statement.specifiers) {
          if (specifier.type !== 'ExportSpecifier' || specifier.exportKind === 'type') continue;
          const exported = specifier.exported.type === 'Identifier' ? specifier.exported.name : specifier.exported.value;
          if (exported !== exportName) continue;
          const next = relativeImportTarget(target, statement.source.value, files, tsPaths);
          if (!next) return undefined;
          matches.push({ target: next, exportName: specifier.local.name });
        }
      }
      if (matches.length === 0) return { target, exportName };
      if (matches.length !== 1) return undefined;
      ({ target, exportName } = matches[0]!);
    }
  }
  const registrations = new Map<string, ImportedPlugin[]>();
  function importedTarget(p: NodePath<CallExpression>, record: ParsedFile): { target: string; exportName: string } | undefined {
    const arg = p.node.arguments[0];
    if (arg?.type !== 'Identifier') return undefined;
    const imported = p.scope.getBinding(arg.name);
    if (!imported?.constant || !imported.referencePaths.length || !imported.referencePaths.every(reference => {
      const call = reference.parentPath;
      return !!call && call.isCallExpression() && call.node.arguments[0] === reference.node && call.node.callee.type === 'MemberExpression' && !call.node.callee.computed && call.node.callee.property.type === 'Identifier' && call.node.callee.property.name === 'register';
    })) return undefined;
    let specifier: string | undefined;
    let exportName = 'default';
    if (imported.path.isImportDefaultSpecifier() || imported.path.isImportSpecifier()) {
      const declaration = imported.path.parentPath;
      if (!declaration?.isImportDeclaration() || declaration.node.importKind === 'type') return undefined;
      if (imported.path.isImportSpecifier()) {
        if (imported.path.node.importKind === 'type') return undefined;
        exportName = imported.path.node.imported.type === 'Identifier' ? imported.path.node.imported.name : imported.path.node.imported.value;
      }
      specifier = declaration.node.source.value;
    } else if (imported.path.isVariableDeclarator() && imported.kind === 'const') {
      const init = imported.path.node.init;
      if ((imported.path.node.end ?? Infinity) >= (p.node.start ?? -1)) return undefined;
      if (init?.type !== 'CallExpression' || init.callee.type !== 'Identifier' || init.callee.name !== 'require' || imported.path.scope.getBinding('require') || init.arguments.length !== 1 || init.arguments[0]?.type !== 'StringLiteral') return undefined;
      specifier = init.arguments[0].value;
    } else return undefined;
    const target = relativeImportTarget(record.file.split(path.sep).join('/'), specifier, files, tsPaths);
    return target ? followReexports(target, exportName) : undefined;
  }
  for (const record of records) {
    const factories = new Set<Binding>();
    const instances = new Map<Binding, boolean | undefined>();
    traverse(record.ast, {
      ImportDeclaration(p) {
        if (p.node.source.value !== 'fastify' || p.node.importKind === 'type') return;
        for (const specifier of p.node.specifiers) {
          if (specifier.type !== 'ImportDefaultSpecifier') continue;
          const binding = p.scope.getBinding(specifier.local.name);
          if (binding) factories.add(binding);
        }
      },
      VariableDeclarator(p) {
        const init = p.node.init;
        if (p.node.id.type !== 'Identifier' || init?.type !== 'CallExpression' || init.callee.type !== 'Identifier' || init.callee.name !== 'require' || p.scope.getBinding('require') || init.arguments.length !== 1 || init.arguments[0]?.type !== 'StringLiteral' || init.arguments[0].value !== 'fastify') return;
        const binding = p.scope.getBinding(p.node.id.name);
        if (binding?.constant) factories.add(binding);
      },
    });
    traverse(record.ast, {
      VariableDeclarator(p) {
        if (p.node.id.type !== 'Identifier' || p.node.init?.type !== 'CallExpression' || p.node.init.callee.type !== 'Identifier') return;
        const factory = p.scope.getBinding(p.node.init.callee.name);
        const instance = p.scope.getBinding(p.node.id.name);
        if (!factory || !factories.has(factory) || !instance?.constant) return;
        const options = p.node.init.arguments[0];
        const head = options?.type === 'ObjectExpression' ? property(options, 'exposeHeadRoutes') : undefined;
        const spread = options?.type === 'ObjectExpression' && options.properties.some(item => item.type !== 'ObjectProperty' || item.computed);
        instances.set(instance, !options || (options.type === 'ObjectExpression' && !head && !spread) ? true : head?.type === 'BooleanLiteral' && !spread ? head.value : undefined);
      },
    });
    traverse(record.ast, {
      CallExpression(p: NodePath<CallExpression>) {
        const call = p.node;
        if (call.callee.type !== 'MemberExpression' || call.callee.computed || call.callee.object.type !== 'Identifier' || call.callee.property.type !== 'Identifier' || call.callee.property.name !== 'register' || p.getFunctionParent()) return;
        const conditionalMount = !!p.findParent(parent => parent.isIfStatement() || parent.isConditionalExpression() || parent.isLogicalExpression() || parent.isSwitchCase() || parent.isTryStatement() || parent.isLoop());
        const instance = p.scope.getBinding(call.callee.object.name);
        if (!instance || !instances.has(instance)) return;
        const resolvedExport = importedTarget(p, record);
        if (!resolvedExport) return;
        const { target, exportName } = resolvedExport;
        const options = call.arguments[1];
        if (options && options.type !== 'ObjectExpression') return;
        if (options?.type === 'ObjectExpression' && options.properties.some(item => item.type !== 'ObjectProperty' || item.computed)) return;
        const prefixNode = options?.type === 'ObjectExpression' ? property(options, 'prefix') : undefined;
        const resolvedPrefix = prefixNode ? resolveString(prefixNode, p.scope) : '';
        if (resolvedPrefix !== undefined && resolvedPrefix !== '' && !resolvedPrefix.startsWith('/')) return;
        const raw = resolvedPrefix === undefined && prefixNode ? record.source.slice(prefixNode.start ?? 0, prefixNode.end ?? 0).replace(/\s+/g, ' ').slice(0, 60) : '';
        const prefix = resolvedPrefix ?? `/<${raw}>`;
        if (resolvedPrefix === undefined) diagnostics.push(createDiagnostic('MT-R003', { rawExpression: raw }, { file: record.display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
        if (conditionalMount) diagnostics.push(createDiagnostic('MT-R005', { feature: 'conditional or loop plugin registration may not execute' }, { file: record.display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
        const entry = { target, exportName, prefix, dynamicPrefix: resolvedPrefix === undefined, conditionalMount, headEnabled: instances.get(instance), mounts: [{ filePath: record.display, line: call.loc?.start.line ?? 1 }], ancestors: [] };
        registrations.set(target, [...(registrations.get(target) ?? []), entry]);
      },
    });
  }
  // Traverse uniquely registered default-exported plugins in registration order.
  // A repeated or cyclic module is left unresolved to avoid inventing a mount.
  const queue = [...registrations.values()].flat();
  while (queue.length) {
    const parent = queue.shift()!;
    if ((registrations.get(parent.target)?.length ?? 0) !== 1 || parent.ancestors.includes(parent.target) || parent.prefix.endsWith('/')) continue;
    const record = recordsByFile.get(parent.target);
    if (!record) continue;
    let pluginNode: Node | undefined;
    let pluginBinding: Binding | undefined;
    let commonJsWrites = 0;
    traverse(record.ast, {
      AssignmentExpression(p) {
        const left = p.node.left;
        if (left.type === 'MemberExpression' && left.object.type === 'Identifier' && left.object.name === 'module' && left.property.type === 'Identifier' && left.property.name === 'exports') commonJsWrites++;
      },
    });
    traverse(record.ast, {
      ExportDefaultDeclaration(p) {
        if (parent.exportName !== 'default') return;
        const fn = p.get('declaration');
        if (!(fn.isFunctionDeclaration() || fn.isFunctionExpression() || fn.isArrowFunctionExpression()) || fn.node.params[0]?.type !== 'Identifier') return;
        const binding = fn.scope.getBinding(fn.node.params[0].name);
        if (binding?.constant) { pluginNode = fn.node; pluginBinding = binding; }
      },
      ExportNamedDeclaration(p) {
        const fn = p.get('declaration');
        if (!fn?.isFunctionDeclaration() || fn.node.id?.name !== parent.exportName || fn.node.params[0]?.type !== 'Identifier') return;
        const binding = fn.scope.getBinding(fn.node.params[0].name);
        if (binding?.constant) { pluginNode = fn.node; pluginBinding = binding; }
      },
      AssignmentExpression(p) {
        if (parent.exportName !== 'default' || p.scope.getBinding('module') || commonJsWrites !== 1 || !p.parentPath.isExpressionStatement() || !p.parentPath.parentPath?.isProgram()) return;
        const left = p.node.left;
        if (left.type !== 'MemberExpression' || left.computed || left.object.type !== 'Identifier' || left.object.name !== 'module' || left.property.type !== 'Identifier' || left.property.name !== 'exports') return;
        const fn = p.get('right');
        if (!(fn.isFunctionExpression() || fn.isArrowFunctionExpression()) || fn.node.params[0]?.type !== 'Identifier') return;
        const binding = fn.scope.getBinding(fn.node.params[0].name);
        if (binding?.constant) { pluginNode = fn.node; pluginBinding = binding; }
      },
    });
    if (!pluginNode || !pluginBinding) continue;
    traverse(record.ast, {
      CallExpression(p: NodePath<CallExpression>) {
        const call = p.node;
        if (call.callee.type !== 'MemberExpression' || call.callee.computed || call.callee.object.type !== 'Identifier' || call.callee.property.type !== 'Identifier' || call.callee.property.name !== 'register' || p.scope.getBinding(call.callee.object.name) !== pluginBinding || p.getFunctionParent()?.node !== pluginNode) return;
        const conditionalMount = !!p.findParent(node => node.isIfStatement() || node.isConditionalExpression() || node.isLogicalExpression() || node.isSwitchCase() || node.isTryStatement() || node.isLoop());
        const resolved = importedTarget(p, record);
        if (!resolved || resolved.target === parent.target || parent.ancestors.includes(resolved.target)) return;
        const options = call.arguments[1];
        if (options && options.type !== 'ObjectExpression') return;
        if (options?.type === 'ObjectExpression' && options.properties.some(item => item.type !== 'ObjectProperty' || item.computed)) return;
        const prefixNode = options?.type === 'ObjectExpression' ? property(options, 'prefix') : undefined;
        const resolvedPrefix = prefixNode ? resolveString(prefixNode, p.scope) : '';
        if (resolvedPrefix !== undefined && resolvedPrefix !== '' && !resolvedPrefix.startsWith('/')) return;
        const raw = resolvedPrefix === undefined && prefixNode ? record.source.slice(prefixNode.start ?? 0, prefixNode.end ?? 0).replace(/\s+/g, ' ').slice(0, 60) : '';
        const prefix = resolvedPrefix ?? `/<${raw}>`;
        if (resolvedPrefix === undefined) diagnostics.push(createDiagnostic('MT-R003', { rawExpression: raw }, { file: record.display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
        if (conditionalMount) diagnostics.push(createDiagnostic('MT-R005', { feature: 'conditional or loop plugin registration may not execute' }, { file: record.display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
        const entry: ImportedPlugin = { ...resolved, prefix: `${parent.prefix}${prefix}`, dynamicPrefix: parent.dynamicPrefix || resolvedPrefix === undefined, conditionalMount: parent.conditionalMount || conditionalMount, headEnabled: parent.headEnabled, mounts: [...parent.mounts, { filePath: record.display, line: call.loc?.start.line ?? 1 }], ancestors: [...parent.ancestors, parent.target] };
        registrations.set(entry.target, [...(registrations.get(entry.target) ?? []), entry]);
        queue.push(entry);
      },
    });
  }
  return registrations;
}

async function filesIn(root: string, rootDisplay: string, diagnostics: Diagnostic[], dir = '', depth = 0): Promise<string[]> {
  const result: string[] = [];
  if (depth > MAX_INPUT_DEPTH) {
    const display = path.join(rootDisplay, dir).split(path.sep).join('/');
    diagnostics.push(createDiagnostic('MT-P001', {file: display, reason: 'directory depth exceeds scan limit'}, {file: display, line: 1, column: 0}));
    return result;
  }
  let entries;
  try { entries = await fs.readdir(path.join(root, dir), { withFileTypes: true }); }
  catch (error) {
    const display = path.join(rootDisplay, dir).split(path.sep).join('/');
    diagnostics.push(createDiagnostic('MT-P001', {file: display, reason: (error as Error).message}, {file: display, line: 1, column: 0}));
    return result;
  }
  for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const relative = path.join(dir, entry.name);
    if (entry.isSymbolicLink() && !['node_modules', '.git', 'dist', 'build', 'coverage', '.worktrees'].includes(entry.name)) {
      const display = path.join(rootDisplay, relative).split(path.sep).join('/');
      diagnostics.push(createDiagnostic('MT-R005', {feature: 'symbolic link was not followed; route discovery may be incomplete'}, {file: display, line: 1, column: 0}));
      continue;
    }
    if (entry.isDirectory() && !['node_modules', '.git', 'dist', 'build', 'coverage', '.worktrees'].includes(entry.name)) {
      const children = await filesIn(root, rootDisplay, diagnostics, relative, depth + 1);
      for (const child of children) result.push(child);
    }
    else if (entry.isFile() && /\.(?:[cm]?js|[cm]?ts)$/.test(entry.name) && !/\.d\.[cm]?ts$/.test(entry.name)) result.push(relative);
  }
  return result;
}

function property(object: ObjectExpression | null | undefined, name: string): Node | undefined {
  const item = object?.properties.find(p => p.type === 'ObjectProperty' && !p.computed && ((p.key.type === 'Identifier' && p.key.name === name) || (p.key.type === 'StringLiteral' && p.key.value === name)));
  return item?.type === 'ObjectProperty' ? item.value : undefined;
}

function resolveString(node: Node | null | undefined, scope: NodePath['scope'], visited = new Set<Binding>()): string | undefined {
  if (!node) return undefined;
  if (node.type === 'StringLiteral') return node.value;
  if (node.type === 'TSAsExpression' || node.type === 'TSTypeAssertion') return resolveString(node.expression, scope, visited);
  if (node.type === 'Identifier') {
    const binding = scope.getBinding(node.name);
    if (!binding || !binding.constant || binding.kind !== 'const' || visited.has(binding) || !binding.path.isVariableDeclarator()) return undefined;
    visited.add(binding);
    return resolveString(binding.path.node.init, binding.path.scope, visited);
  }
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const left = resolveString(node.left, scope, new Set(visited));
    const right = resolveString(node.right, scope, new Set(visited));
    return left === undefined || right === undefined ? undefined : left + right;
  }
  if (node.type === 'TemplateLiteral') {
    let value = node.quasis[0]?.value.cooked ?? '';
    for (let i = 0; i < node.expressions.length; i++) {
      const part = resolveString(node.expressions[i], scope, new Set(visited));
      if (part === undefined) return undefined;
      value += part + (node.quasis[i + 1]?.value.cooked ?? '');
    }
    return value;
  }
  return undefined;
}

function importedHandler(binding: Binding, file: string, records: ParsedFile[], tsPaths?: TsPaths): { node: Node; record: ParsedFile } | undefined {
  if (!binding.constant || !(binding.path.isImportSpecifier() || binding.path.isImportDefaultSpecifier()) || !binding.path.parentPath?.isImportDeclaration()) return;
  const declaration = binding.path.parentPath.node;
  if (declaration.importKind === 'type' || (binding.path.isImportSpecifier() && binding.path.node.importKind === 'type')) return;
  const imported = binding.path.isImportDefaultSpecifier() ? 'default' : binding.path.node.imported.type === 'Identifier' ? binding.path.node.imported.name : binding.path.node.imported.value;
  const files = new Set(records.map(record => record.file.split(path.sep).join('/')));
  const target = relativeImportTarget(file.split(path.sep).join('/'), declaration.source.value, files, tsPaths);
  const record = records.find(item => item.file.split(path.sep).join('/') === target);
  if (!record) return;
  for (const statement of record.ast.program.body) {
    if (imported === 'default' && statement.type === 'ExportDefaultDeclaration' && (statement.declaration.type === 'FunctionDeclaration' || statement.declaration.type === 'FunctionExpression' || statement.declaration.type === 'ArrowFunctionExpression')) return {node: statement.declaration, record};
    if (statement.type !== 'ExportNamedDeclaration' || !statement.declaration) continue;
    if (statement.declaration.type === 'FunctionDeclaration' && statement.declaration.id?.name === imported) return {node: statement.declaration, record};
    if (statement.declaration.type === 'VariableDeclaration' && statement.declaration.kind === 'const') for (const item of statement.declaration.declarations) {
      if (item.id.type === 'Identifier' && item.id.name === imported && (item.init?.type === 'ArrowFunctionExpression' || item.init?.type === 'FunctionExpression')) return {node: item.init, record};
    }
  }
  return undefined;
}

export async function scanFastify(root: string, budget: FastifyScanBudget = {}): Promise<ApiModel> {
  const absoluteRoot = path.resolve(root);
  const rootDisplay = path.relative(process.cwd(), absoluteRoot).split(path.sep).join('/') || '.';
  let projectName = path.basename(absoluteRoot);
  try { projectName = (JSON.parse(await readBoundedFile(path.join(absoluteRoot, 'package.json'), 'manifest', CONFIG_FILE_BYTES)) as { name?: string }).name || projectName; } catch { /* optional manifest */ }
  const routes: Route[] = [];
  const diagnostics: Diagnostic[] = [];
  diagnostics.push(createDiagnostic('MT-R005', { feature: 'Fastify route discovery is incomplete: plugin registrations and dynamic declarations may hide routes' }, { file: rootDisplay }));
  const records: ParsedFile[] = [];
  const maxFiles = budget.maxFiles ?? DEFAULT_PROJECT_FILE_BUDGET;
  const maxSourceBytes = budget.maxSourceBytes ?? DEFAULT_PROJECT_SOURCE_BUDGET;
  const deadlineMs = budget.deadlineMs ?? DEFAULT_PROJECT_DEADLINE_MS;
  const now = budget.now ?? Date.now;
  const startedAt = now();
  let sourceBytes = 0;
  const discoveredFiles = await filesIn(absoluteRoot, rootDisplay, diagnostics);
  for (let index = 0; index < discoveredFiles.length; index++) {
    const file = discoveredFiles[index]!;
    if (index >= maxFiles) {
      diagnostics.push(createDiagnostic('MT-P001', { file: rootDisplay, reason: `project file budget exceeded (${maxFiles})` }, {file: rootDisplay, line: 1, column: 0}));
      break;
    }
    if (now() - startedAt > deadlineMs) {
      diagnostics.push(createDiagnostic('MT-P001', { file: rootDisplay, reason: `project wall-clock deadline exceeded (${deadlineMs} ms)` }, {file: rootDisplay, line: 1, column: 0}));
      break;
    }
    const display = path.join(rootDisplay, file).split(path.sep).join('/');
    let source: string;
    try { source = await readBoundedFile(path.join(absoluteRoot, file), 'source', CONFIG_FILE_BYTES); }
    catch (error) { diagnostics.push(createDiagnostic('MT-P001', { file: display, reason: (error as Error).message }, {file: display, line: 1, column: 0})); continue; }
    sourceBytes += Buffer.byteLength(source);
    if (sourceBytes > maxSourceBytes) {
      diagnostics.push(createDiagnostic('MT-P001', { file: display, reason: `project source budget exceeded (${maxSourceBytes} bytes)` }, {file: display, line: 1, column: 0}));
      break;
    }
    let ast;
    try { ast = await parseBounded(source); }
    catch (error) { const location = (error as {loc?: {line?: number; column?: number}}).loc; diagnostics.push(createDiagnostic('MT-P001', { file: display, reason: (error as Error).message }, {file: display, line: location?.line ?? 1, column: location?.column ?? 0})); continue; }
    records.push({ file, source, display, ast });
  }
  let tsPaths: TsPaths | undefined;
  try {
    const raw = await readBoundedFile(path.join(absoluteRoot, 'tsconfig.json'), 'tsconfig', CONFIG_FILE_BYTES);
    const cleaned = raw.replace(/("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/.*$/gm, (_match, quoted: string | undefined) => quoted ?? '').replace(/,\s*([}\]])/g, '$1');
    const config = JSON.parse(cleaned) as { extends?: unknown; compilerOptions?: { baseUrl?: unknown; paths?: unknown } };
    const options = config.compilerOptions;
    // Inherited configurations need full TypeScript resolution; do not guess.
    if (!config.extends && options && (options.baseUrl === undefined || (typeof options.baseUrl === 'string' && !path.posix.isAbsolute(options.baseUrl))) && options.paths && typeof options.paths === 'object' && !Array.isArray(options.paths)) {
      tsPaths = { baseUrl: options.baseUrl ?? '.', paths: options.paths as Record<string, string[]> };
    }
  } catch { /* Missing or unsupported tsconfig leaves imports unresolved. */ }
  const importedPlugins = collectImportedPlugins(records, diagnostics, tsPaths);
  for (const { file, source, display, ast } of records) {
    const factories = new Set<Binding>();
    const instances = new Map<Binding, boolean | undefined>();
    const pluginContexts = new Map<Binding, { prefix: string; chain: Array<{ filePath: string; line: number }>; functionNode: Node; dynamicPrefix?: boolean; conditionalMount?: boolean }>();
    const repeatedContexts = new Map<Binding, ImportedPlugin[]>();
    const hookParents = new Map<Binding, Binding>();
    const hookRegistrationOrder = new Map<Binding, number>();
    traverse(ast, {
      ImportDeclaration(p) { if (p.node.source.value === 'fastify' && p.node.importKind !== 'type') for (const s of p.node.specifiers) if (s.type === 'ImportDefaultSpecifier' || s.type === 'ImportNamespaceSpecifier' || (s.type === 'ImportSpecifier' && s.importKind !== 'type' && s.imported.type === 'Identifier' && s.imported.name === 'fastify')) { const b = p.scope.getBinding(s.local.name); if (b?.constant) factories.add(b); } },
      VariableDeclarator(p) {
        if (p.node.id.type !== 'Identifier' || p.node.init?.type !== 'CallExpression') return;
        const init = p.node.init;
        if (init.callee.type === 'Identifier' && init.callee.name === 'require' && !p.scope.getBinding('require') && init.arguments[0]?.type === 'StringLiteral' && init.arguments[0].value === 'fastify') { const b = p.scope.getBinding(p.node.id.name); if (b?.constant) factories.add(b); }
      },
    });
    traverse(ast, {
      VariableDeclarator(p) {
        if (p.node.id.type !== 'Identifier' || p.node.init?.type !== 'CallExpression') return;
        const call = p.node.init;
        const factory = call.callee.type === 'Identifier' ? p.scope.getBinding(call.callee.name) : undefined;
        const directRequire = call.callee.type === 'CallExpression' && call.callee.callee.type === 'Identifier' && call.callee.callee.name === 'require' && !p.scope.getBinding('require') && call.callee.arguments[0]?.type === 'StringLiteral' && call.callee.arguments[0].value === 'fastify';
        if ((!factory || !factories.has(factory)) && !directRequire) return;
        const binding = p.scope.getBinding(p.node.id.name);
        const options = call.arguments[0];
        const value = options?.type === 'ObjectExpression' ? property(options, 'exposeHeadRoutes') : undefined;
        const hasSpread = options?.type === 'ObjectExpression' && options.properties.some(item => item.type === 'SpreadElement');
        const enabled = !options || (options.type === 'ObjectExpression' && !value && !hasSpread) ? true : value?.type === 'BooleanLiteral' && !hasSpread ? value.value : undefined;
        if (binding?.constant) instances.set(binding, enabled);
      },
    });
    const imports = importedPlugins.get(file.split(path.sep).join('/'));
    let containsRegistration = false;
    if (imports && imports.length > 1) traverse(ast, { CallExpression(p) { if (p.node.callee.type === 'MemberExpression' && !p.node.callee.computed && p.node.callee.property.type === 'Identifier' && p.node.callee.property.name === 'register') containsRegistration = true; } });
    const repeatedDefaultFunction = ast.program.body.some(statement => statement.type === 'ExportDefaultDeclaration' && statement.declaration.type === 'FunctionDeclaration');
    const repeatedSafe = !!imports && imports.length > 1 && repeatedDefaultFunction && !containsRegistration && imports.every(item => !item.conditionalMount && item.ancestors.length === 0 && item.exportName === 'default' && item.headEnabled === imports[0]!.headEnabled && /^\/(?:[A-Za-z0-9._-]+\/?)+$/.test(item.prefix) && !item.prefix.endsWith('/'));
    if (imports && (imports.length === 1 || repeatedSafe) && imports[0]!.ancestors.every(ancestor => importedPlugins.get(ancestor)?.length === 1)) {
      let commonJsWrites = 0;
      traverse(ast, {
        AssignmentExpression(p) {
          const left = p.node.left;
          if (left.type === 'MemberExpression' && left.object.type === 'Identifier' && left.object.name === 'module' && left.property.type === 'Identifier' && left.property.name === 'exports') commonJsWrites++;
        },
      });
      traverse(ast, {
        ExportDefaultDeclaration(p) {
          if (imports[0]!.exportName !== 'default') return;
          const fn = p.get('declaration');
          if (fn.isCallExpression() && imports[0]!.ancestors.length === 0) {
            const callee = fn.get('callee');
            if (!callee.isIdentifier()) return;
            const binding = callee.scope.getBinding(callee.node.name);
            if (!binding?.constant || !binding.path.isImportDefaultSpecifier() || !binding.path.parentPath?.isImportDeclaration() || binding.path.parentPath.node.importKind === 'type' || binding.path.parentPath.node.source.value !== 'fastify-plugin') return;
            const args = fn.get('arguments');
            const plugin = args[0];
            if (!plugin || !(plugin.isFunctionExpression() || plugin.isArrowFunctionExpression()) || plugin.node.params[0]?.type !== 'Identifier' || args.length > 2) return;
            const wrapperOptions = fn.node.arguments[1];
            if (wrapperOptions && wrapperOptions.type !== 'ObjectExpression') return;
            if (wrapperOptions?.type === 'ObjectExpression' && wrapperOptions.properties.some(item => item.type !== 'ObjectProperty' || item.computed)) return;
            const encapsulate = wrapperOptions?.type === 'ObjectExpression' ? property(wrapperOptions, 'encapsulate') : undefined;
            if (encapsulate && encapsulate.type !== 'BooleanLiteral') return;
            const child = plugin.scope.getBinding(plugin.node.params[0].name);
            if (!child?.constant) return;
            instances.set(child, imports[0]!.headEnabled);
            pluginContexts.set(child, { prefix: encapsulate?.value === true ? imports[0]!.prefix : '', chain: imports[0]!.mounts, functionNode: plugin.node, dynamicPrefix: encapsulate?.value === true && imports[0]!.dynamicPrefix, conditionalMount: imports[0]!.conditionalMount });
            return;
          }
          if (!(fn.isFunctionDeclaration() || fn.isFunctionExpression() || fn.isArrowFunctionExpression()) || fn.node.params[0]?.type !== 'Identifier') return;
          const child = fn.scope.getBinding(fn.node.params[0].name);
          if (!child?.constant) return;
          instances.set(child, imports[0]!.headEnabled);
          pluginContexts.set(child, { prefix: imports[0]!.prefix, chain: imports[0]!.mounts, functionNode: fn.node, dynamicPrefix: imports[0]!.dynamicPrefix, conditionalMount: imports[0]!.conditionalMount });
          if (repeatedSafe) repeatedContexts.set(child, imports.slice(1));
        },
        ExportNamedDeclaration(p) {
          const fn = p.get('declaration');
          if (fn?.isFunctionDeclaration() && fn.node.id?.name === imports[0]!.exportName && fn.node.params[0]?.type === 'Identifier') {
            const child = fn.scope.getBinding(fn.node.params[0].name);
            if (!child?.constant) return;
            instances.set(child, imports[0]!.headEnabled);
            pluginContexts.set(child, { prefix: imports[0]!.prefix, chain: imports[0]!.mounts, functionNode: fn.node, dynamicPrefix: imports[0]!.dynamicPrefix, conditionalMount: imports[0]!.conditionalMount });
          } else if (fn?.isVariableDeclaration() && fn.node.kind === 'const') {
            for (const declarator of fn.get('declarations')) {
              if (declarator.node.id.type !== 'Identifier' || declarator.node.id.name !== imports[0]!.exportName) continue;
              const initializer = declarator.get('init');
              if (!(initializer.isFunctionExpression() || initializer.isArrowFunctionExpression()) || initializer.node.params[0]?.type !== 'Identifier') continue;
              const child = initializer.scope.getBinding(initializer.node.params[0].name);
              if (!child?.constant) continue;
              instances.set(child, imports[0]!.headEnabled);
              pluginContexts.set(child, { prefix: imports[0]!.prefix, chain: imports[0]!.mounts, functionNode: initializer.node, dynamicPrefix: imports[0]!.dynamicPrefix, conditionalMount: imports[0]!.conditionalMount });
            }
          }
        },
        AssignmentExpression(p) {
          if (imports[0]!.exportName !== 'default' || p.scope.getBinding('module') || commonJsWrites !== 1 || !p.parentPath.isExpressionStatement() || !p.parentPath.parentPath?.isProgram()) return;
          const left = p.node.left;
          if (left.type !== 'MemberExpression' || left.computed || left.object.type !== 'Identifier' || left.object.name !== 'module' || left.property.type !== 'Identifier' || left.property.name !== 'exports') return;
          const fn = p.get('right');
          if (!(fn.isFunctionExpression() || fn.isArrowFunctionExpression()) || fn.node.params[0]?.type !== 'Identifier') return;
          const child = fn.scope.getBinding(fn.node.params[0].name);
          if (!child?.constant) return;
          instances.set(child, imports[0]!.headEnabled);
          pluginContexts.set(child, { prefix: imports[0]!.prefix, chain: imports[0]!.mounts, functionNode: fn.node, dynamicPrefix: imports[0]!.dynamicPrefix, conditionalMount: imports[0]!.conditionalMount });
        },
      });
    }
    // Resolve only uniquely referenced local functions registered at the top level.
    // Const initializers must occur before registration; other forms remain diagnostic.
    const resolvedNamedRegistrations = new WeakSet<CallExpression>();
    traverse(ast, {
      CallExpression(p: NodePath<CallExpression>) {
        const call = p.node;
        if (call.callee.type !== 'MemberExpression' || call.callee.computed || call.callee.property.type !== 'Identifier' || call.callee.property.name !== 'register' || call.callee.object.type !== 'Identifier' || p.getFunctionParent()) return;
        const instance = p.scope.getBinding(call.callee.object.name);
        if (!instance || !instances.has(instance) || call.arguments[0]?.type !== 'Identifier') return;
        const plugin = p.scope.getBinding(call.arguments[0].name);
        if (!plugin?.constant || plugin.referencePaths.length !== 1) return;
        const declaration = plugin.path;
        const fn = declaration.isFunctionDeclaration() ? declaration : declaration.isVariableDeclarator() && plugin.kind === 'const' && (declaration.node.end ?? Infinity) < (call.start ?? -1) ? declaration.get('init') : undefined;
        if (!fn || !(fn.isFunctionDeclaration() || fn.isFunctionExpression() || fn.isArrowFunctionExpression())) return;
        if (fn.node.params[0]?.type !== 'Identifier') return;
        const child = fn.scope.getBinding(fn.node.params[0].name);
        const options = call.arguments[1];
        if (!child?.constant || (options && options.type !== 'ObjectExpression')) return;
        if (options?.type === 'ObjectExpression' && options.properties.some(item => item.type !== 'ObjectProperty' || item.computed)) return;
        const prefixNode = options?.type === 'ObjectExpression' ? property(options, 'prefix') : undefined;
        const prefix = prefixNode ? resolveString(prefixNode, p.scope) : '';
        if (prefix === undefined || (prefix !== '' && !prefix.startsWith('/')) || p.findParent(parent => parent.isIfStatement() || parent.isConditionalExpression() || parent.isLogicalExpression() || parent.isSwitchCase() || parent.isTryStatement() || parent.isLoop())) return;
        instances.set(child, instances.get(instance));
        hookParents.set(child, instance);
        hookRegistrationOrder.set(child, call.start ?? 0);
        pluginContexts.set(child, { prefix, chain: [{ filePath: display, line: call.loc?.start.line ?? 1 }], functionNode: fn.node });
        resolvedNamedRegistrations.add(call);
      },
    });
    traverse(ast, {
      CallExpression(p: NodePath<CallExpression>) {
        const call = p.node;
        if (call.callee.type !== 'MemberExpression' || call.callee.computed || call.callee.object.type !== 'Identifier' || call.callee.property.type !== 'Identifier') return;
        const method = call.callee.property.name.toUpperCase();
        const binding = p.scope.getBinding(call.callee.object.name);
        const currentContext = binding ? pluginContexts.get(binding) : undefined;
        if (currentContext && p.getFunctionParent()?.node !== currentContext.functionNode && (methods.has(method) || method === 'REGISTER' || method === 'ROUTE' || method === 'ALL')) {
          diagnostics.push(createDiagnostic('MT-R005', { feature: 'nested function may contain routes not included in this scan' }, { file: display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
          return;
        }
        if (method === 'REGISTER' && binding && instances.has(binding)) {
          if (resolvedNamedRegistrations.has(call)) return;
          const pluginArg = call.arguments[0];
          const pluginBinding = pluginArg?.type === 'Identifier' ? p.scope.getBinding(pluginArg.name) : undefined;
          const importPath = pluginBinding?.path.isImportDefaultSpecifier() && pluginBinding.path.parentPath?.isImportDeclaration() ? pluginBinding.path.parentPath.node.source.value : undefined;
          const requireInit = pluginBinding?.path.isVariableDeclarator() ? pluginBinding.path.node.init : undefined;
          const requirePath = requireInit?.type === 'CallExpression' && requireInit.callee.type === 'Identifier' && requireInit.callee.name === 'require' && !pluginBinding?.path.scope.getBinding('require') && requireInit.arguments[0]?.type === 'StringLiteral' ? requireInit.arguments[0].value : undefined;
          if (pluginBinding?.constant && (importPath === '@fastify/autoload' || requirePath === '@fastify/autoload')) {
            diagnostics.push(createDiagnostic('MT-R005', { feature: 'Autoload may register routes not included in this scan' }, { file: display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
            return;
          }
          const plugin = p.get('arguments')[0];
          const options = call.arguments[1];
          const parent = pluginContexts.get(binding);
          const prefixNode = options?.type === 'ObjectExpression' ? property(options, 'prefix') : undefined;
          const hasSpread = options?.type === 'ObjectExpression' && options.properties.some(item => item.type !== 'ObjectProperty' || item.computed);
          const prefix = prefixNode ? resolveString(prefixNode, p.scope) : '';
          const conditional = p.findParent(parentPath => parentPath.isIfStatement() || parentPath.isConditionalExpression() || parentPath.isLogicalExpression() || parentPath.isSwitchCase() || parentPath.isTryStatement() || parentPath.isLoop());
          if (plugin && (plugin.isFunctionExpression() || plugin.isArrowFunctionExpression()) && plugin.node.params[0]?.type === 'Identifier' && prefixNode && prefix === undefined && !hasSpread) {
            const child = plugin.scope.getBinding(plugin.node.params[0].name);
            if (child?.constant) {
              const raw = source.slice(prefixNode.start ?? 0, prefixNode.end ?? 0).replace(/\s+/g, ' ').slice(0, 60);
              instances.set(child, instances.get(binding));
              hookParents.set(child, binding);
              hookRegistrationOrder.set(child, call.start ?? 0);
              pluginContexts.set(child, { prefix: `${parent?.prefix ?? ''}/<${raw}>`, chain: [...(parent?.chain ?? []), { filePath: display, line: call.loc?.start.line ?? 1 }], functionNode: plugin.node, dynamicPrefix: true, conditionalMount: !!conditional || parent?.conditionalMount });
              diagnostics.push(createDiagnostic('MT-R003', { rawExpression: raw }, { file: display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
              diagnostics.push(createDiagnostic('MT-R005', { feature: 'plugin registration contains a dynamic prefix; routes are uncertain' }, { file: display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
              return;
            }
          }
          if (plugin && (plugin.isFunctionExpression() || plugin.isArrowFunctionExpression()) && plugin.node.params[0]?.type === 'Identifier' && (!options || options.type === 'ObjectExpression') && !hasSpread && prefix !== undefined && (prefix === '' || prefix.startsWith('/'))) {
            const child = plugin.scope.getBinding(plugin.node.params[0].name);
            if (child?.constant) {
              instances.set(child, instances.get(binding));
              hookParents.set(child, binding);
              hookRegistrationOrder.set(child, call.start ?? 0);
              pluginContexts.set(child, { prefix: `${parent?.prefix ?? ''}${prefix}`, chain: [...(parent?.chain ?? []), { filePath: display, line: call.loc?.start.line ?? 1 }], functionNode: plugin.node, dynamicPrefix: parent?.dynamicPrefix, conditionalMount: !!conditional || parent?.conditionalMount });
              if (conditional) diagnostics.push(createDiagnostic('MT-R005', { feature: 'conditional plugin registration; routes are uncertain' }, { file: display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
              return;
            }
          }
          diagnostics.push(createDiagnostic('MT-R005', { feature: 'plugin registration may contain routes not included in this scan' }, { file: display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
          return;
        }
        if (!methods.has(method) && method !== 'ROUTE' && method !== 'ALL') return;
        if (!binding || !instances.has(binding)) {
          diagnostics.push(createDiagnostic('MT-R005', { feature: 'route receiver cannot be resolved; routes may be missing' }, { file: display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
          return;
        }
        const line = call.loc?.start.line ?? 1;
        const column = call.loc?.start.column ?? 0;
        const warn = (feature: string) => diagnostics.push(createDiagnostic('MT-R005', { feature }, { file: display, line, column }));
        const obj = method === 'ROUTE' && call.arguments[0]?.type === 'ObjectExpression' ? call.arguments[0] : undefined;
        const pathNode = obj ? property(obj, 'url') ?? property(obj, 'path') : call.arguments[0];
        const methodNode = obj ? property(obj, 'method') : undefined;
        let routeMethods: string[] = method === 'ALL' ? [...methods] : [method];
        if (method === 'ALL') warn('all() also registers QUERY and TRACE, which the model cannot represent');
        if (method === 'ROUTE') {
          const nodes = methodNode?.type === 'ArrayExpression' ? methodNode.elements : [methodNode];
          routeMethods = nodes.map(n => resolveString(n, p.scope)?.toUpperCase()).filter((v): v is string => !!v && methods.has(v));
          if (!obj || !nodes.length || routeMethods.length !== nodes.length) warn('dynamic or unsupported route method');
        }
        if (!pathNode || pathNode.type === 'SpreadElement' || pathNode.type === 'ArgumentPlaceholder') { warn('missing or dynamic route path'); return; }
        const resolved = resolveString(pathNode, p.scope);
        const raw = source.slice(pathNode.start ?? 0, pathNode.end ?? 0);
        const localPath = resolved ?? `/<${raw.replace(/\s+/g, ' ').slice(0, 60)}>`;
        const context = pluginContexts.get(binding);
        const repeats = repeatedContexts.get(binding) ?? [];
        if (repeats.length && localPath === '/') { warn('repeated plugin root slash behaviour is not yet resolved; routes may be missing'); return; }
        const options = obj ?? (call.arguments[1]?.type === 'ObjectExpression' ? call.arguments[1] : undefined);
        const hasSpread = options?.properties.some(item => item.type !== 'ObjectProperty' || item.computed) ?? false;
        let routePaths = [`${context?.prefix ?? ''}${localPath}` || '/'];
        if (context?.prefix && context.prefix.endsWith('/')) {
          warn('plugin root or trailing-slash prefix behaviour is not yet resolved; routes may be missing');
          return;
        }
        if (context?.prefix && localPath === '/') {
          const modeNode = property(options, 'prefixTrailingSlash');
          const mode = modeNode ? resolveString(modeNode, p.scope) : 'both';
          if (hasSpread || !mode || !['both', 'slash', 'no-slash'].includes(mode)) {
            warn('plugin root slash mode cannot be resolved; routes may be missing');
            return;
          }
          if (mode === 'both') warn('plugin root alias with a trailing slash shares a normalized endpoint ID and is not represented separately');
          routePaths = [mode === 'slash' ? `${context.prefix}/` : context.prefix];
        }
        const special = routePaths.some(routePath => /\*|:[^/]+\(/.test(routePath));
        if (hasSpread) warn('route options contain a spread whose values cannot be resolved');
        const localHead = property(options, 'exposeHeadRoute');
        const globalHead = instances.get(binding);
        const head = hasSpread ? undefined : localHead?.type === 'BooleanLiteral' ? localHead.value : localHead ? undefined : globalHead;
        if (head === undefined && routeMethods.includes('GET')) warn('dynamic exposeHeadRoute option');
        if (resolved === undefined) diagnostics.push(createDiagnostic('MT-R003', { rawExpression: raw }, { file: display, line, column }));
        if (special) warn('wildcard or regex path matching is not represented by the model');
        const conditional = p.findParent(parent => parent.isIfStatement() || parent.isConditionalExpression() || parent.isLogicalExpression() || parent.isSwitchCase() || parent.isTryStatement() || parent.isLoop());
        if (conditional) warn('conditional or loop route registration may not execute');
        const handler = obj ? property(obj, 'handler') : call.arguments[call.arguments.length - 1];
        let handlerNode: Node | undefined;
        let handlerAst = ast;
        let handlerFile = display;
        if (handler?.type === 'FunctionExpression' || handler?.type === 'ArrowFunctionExpression') handlerNode = handler;
        else if (handler?.type === 'Identifier') {
          const handlerBinding = p.scope.getBinding(handler.name);
          if (handlerBinding?.path.isFunctionDeclaration()) handlerNode = handlerBinding.path.node;
          else if (handlerBinding) {
            const imported = importedHandler(handlerBinding, file, records, tsPaths);
            if (imported) { handlerNode = imported.node; handlerAst = imported.record.ast; handlerFile = imported.record.display; }
          }
          if (!handlerNode && handlerBinding?.constant && handlerBinding.path.isVariableDeclarator()) {
            const init = handlerBinding.path.node.init;
            if (init?.type === 'FunctionExpression' || init?.type === 'ArrowFunctionExpression') handlerNode = init;
          }
        }
        if (!handlerNode) {
          diagnostics.push(createDiagnostic('MT-I001', { reason: 'Fastify handler could not be statically resolved' }, { file: display, line, column }));
        }
        const handlerLocation = handlerNode?.loc?.start;
        for (const routeMethod of routeMethods) for (const routePath of routePaths) {
          const endpoint: Endpoint = { id: generateEndpointId(routeMethod, routePath), method: routeMethod as HttpMethod, path: routePath, ...(context ? { mountChain: context.chain } : {}), ...(handlerLocation ? { description: `Handler: ${handlerFile}:${handlerLocation.line}:${handlerLocation.column}` } : {}), auth: { type: 'unknown' }, effect: 'unknown', params: [...(resolved === undefined ? '' : context?.dynamicPrefix ? localPath : routePath).matchAll(/:([A-Za-z0-9_]+)/g)].map(match => ({ name: match[1]!, in: 'path', required: true, provenance: { kind: 'literal', filePath: display, line, column } })), responses: [], middleware: [], provenance: { kind: resolved === undefined || context?.dynamicPrefix ? 'unresolved' : pathNode.type === 'StringLiteral' ? 'literal' : 'resolved', filePath: display, line, column }, confidence: resolved === undefined || context?.dynamicPrefix || context?.conditionalMount || special || conditional || hasSpread ? 'uncertain' : 'confirmed', confidenceReason: resolved === undefined || context?.dynamicPrefix ? 'MT-R003' : context?.conditionalMount || special || conditional || hasSpread ? 'MT-R005' : null };
          applyRouteSchema(endpoint, options, p.scope, display, diagnostics);
          applyRouteGenerics(ast, call, endpoint, display, diagnostics);
          extractRequestInputs(handlerAst, handlerNode, endpoint, handlerFile);
          applyEffectEvidence(handlerAst, handlerNode, endpoint, handlerFile);
          applyHookEvidence(ast, binding, options, endpoint, display, diagnostics, hookParents, hookRegistrationOrder);
          routes.push({ endpoint, headEnabled: head === true });
          for (const repeat of repeats) {
            const repeatedPath = `${repeat.prefix}${localPath}`;
            routes.push({ endpoint: { ...endpoint, id: generateEndpointId(routeMethod, repeatedPath), path: repeatedPath, mountChain: repeat.mounts }, headEnabled: head === true });
          }
        }
      },
    });
  }
  const declaredHeads = new Set(routes.filter(r => r.endpoint.method === 'HEAD').map(r => r.endpoint.path));
  const endpoints = routes.map(r => r.endpoint);
  for (const route of routes) if (route.endpoint.method === 'GET' && route.headEnabled && !declaredHeads.has(route.endpoint.path)) {
    declaredHeads.add(route.endpoint.path);
    endpoints.push({ ...route.endpoint, id: generateEndpointId('HEAD', route.endpoint.path), method: 'HEAD', provenance: { ...route.endpoint.provenance, kind: 'inferred' } });
  }
  const unique = new Map<string, Endpoint>();
  for (const endpoint of endpoints) {
    if (unique.has(endpoint.id)) {
      diagnostics.push(createDiagnostic('MT-R005', { feature: `duplicate route ${endpoint.id}; declarations cannot be represented uniquely` }, { file: endpoint.provenance.filePath, line: endpoint.provenance.line }));
    } else unique.set(endpoint.id, endpoint);
  }
  return { modelVersion: '1.2.0', project: { name: projectName, framework: 'fastify', language: 'javascript', root: rootDisplay }, endpoints: sortEndpoints([...unique.values()]), diagnostics };
}
