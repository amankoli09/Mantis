import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';
import { hasStaticReadEvidence } from './effect-inference.js';
import { inferFastifyAuth } from './auth-inference.js';
import { extractFastifyMiddleware } from './middleware-inference.js';
import { extractFastifySchemaParams } from './schema-inference.js';
import { collectFastifyParams, mergeFastifyParams } from './param-inference.js';
import traverseModule, { type Binding, type NodePath, type TraverseOptions } from '@babel/traverse';
import type { CallExpression, File, Node, ObjectExpression } from '@babel/types';
import { CONFIG_FILE_BYTES, readBoundedFile, createDiagnostic, generateEndpointId, sortEndpoints, type ApiModel, type Diagnostic, type Endpoint, type HttpMethod } from '@mantis/core';

type TraverseFn = (parent: Node | Node[], options?: TraverseOptions) => void;
const traverse: TraverseFn = typeof traverseModule === 'function' ? traverseModule as unknown as TraverseFn : (traverseModule as unknown as { default: TraverseFn }).default;
const methods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']);
type Route = { endpoint: Endpoint; headEnabled: boolean };
type ParsedFile = { file: string; source: string; display: string; ast: File };
type ImportedPlugin = { target: string; exportName: string; prefix: string; headEnabled: boolean | undefined; mounts: Array<{ filePath: string; line: number }>; ancestors: string[]; dynamicPrefix?: boolean; conditionalMount?: boolean; emptyOptions?: boolean };
type TsPaths = { baseUrl: string; paths: Record<string, string[]> };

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


function boundModule(binding: Binding | undefined): string | undefined {
  if (!binding?.constant) return undefined;

  if (binding.path.isImportDefaultSpecifier() ||
      binding.path.isImportNamespaceSpecifier()) {
    const declaration = binding.path.parentPath;
    if (declaration?.isImportDeclaration() &&
        declaration.node.importKind !== 'type') {
      return declaration.node.source.value;
    }
  }

  if (binding.kind === 'const' && binding.path.isVariableDeclarator()) {
    const init = binding.path.node.init;
    if (init?.type === 'CallExpression' &&
        init.callee.type === 'Identifier' &&
        init.callee.name === 'require' &&
        !binding.path.scope.getBinding('require') &&
        init.arguments.length === 1 &&
        init.arguments[0]?.type === 'StringLiteral') {
      return init.arguments[0].value;
    }
  }

  return undefined;
}

function isAutoload(moduleName: string | undefined): boolean {
  return moduleName === '@fastify/autoload' ||
    moduleName === 'fastify-autoload';
}


type FastifyManifest = {
  name?: string;
  main?: unknown;
  scripts?: Record<string, unknown>;
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
  directories?: { test?: unknown };
};

function fastifyCliEntry(manifest: FastifyManifest): string | undefined {
  const cliDependency = manifest.dependencies?.['fastify-cli'] ??
    manifest.devDependencies?.['fastify-cli'];

  const start = manifest.scripts?.start;

  if (typeof cliDependency !== 'string' ||
      typeof start !== 'string') return undefined;

  const tokens = start.trim().split(/\s+/);

  if (tokens[0] !== 'fastify' || tokens[1] !== 'start') return undefined;

  const entry = tokens[tokens.length - 1];

  if (!entry ||
      !/^(?:\.\/)?[A-Za-z0-9_./-]+\.(?:js|cjs|mjs|ts|cts|mts)$/.test(entry) ||
      path.posix.isAbsolute(entry) ||
      entry.split('/').includes('..')) return undefined;

  for (let i = 2; i < tokens.length - 1; i++) {
    if (!['-l', '--log-level'].includes(tokens[i]!)) return undefined;

    i++;

    if (i >= tokens.length - 1 ||
        !['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'].includes(tokens[i]!)) {
      return undefined;
    }
  }

  const resolved = path.posix.normalize(entry);

  if (manifest.main !== undefined &&
      (typeof manifest.main !== 'string' ||
       path.posix.normalize(manifest.main) !== resolved)) return undefined;

  return resolved;
}

function isDesmJoin(binding: Binding | undefined): boolean {
  if (!binding?.constant || !binding.path.isImportSpecifier()) return false;

  const declaration = binding.path.parentPath;
  const imported = binding.path.node.imported;

  return !!declaration?.isImportDeclaration() &&
    declaration.node.source.value === 'desm' &&
    declaration.node.importKind !== 'type' &&
    binding.path.node.importKind !== 'type' &&
    imported.type === 'Identifier' &&
    imported.name === 'join';
}

function staticAutoPrefix(node: Node): string | undefined {
  if (node.type !== 'ExportNamedDeclaration' ||
      node.declaration?.type !== 'VariableDeclaration' ||
      node.declaration.kind !== 'const' ||
      node.declaration.declarations.length !== 1) return undefined;

  const item = node.declaration.declarations[0];

  if (item?.id.type !== 'Identifier' ||
      item.id.name !== 'autoPrefix' ||
      item.init?.type !== 'StringLiteral' ||
      !/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(item.init.value)) {
    return undefined;
  }

  return item.init.value;
}

function emptyOptionsAssignment(
  node: Node | undefined,
  scope: NodePath['scope'],
  binding: Binding | undefined,
): boolean {
  if (!binding ||
      node?.type !== 'CallExpression' ||
      node.callee.type !== 'MemberExpression' ||
      node.callee.computed ||
      node.callee.object.type !== 'Identifier' ||
      node.callee.object.name !== 'Object' ||
      scope.getBinding('Object') ||
      node.callee.property.type !== 'Identifier' ||
      node.callee.property.name !== 'assign' ||
      node.arguments.length !== 2) return false;

  const [target, options] = node.arguments;

  return target?.type === 'ObjectExpression' &&
    target.properties.length === 0 &&
    options?.type === 'Identifier' &&
    scope.getBinding(options.name) === binding;
}

function autoloadDirectory(
  node: Node | undefined,
  scope: NodePath['scope'],
  importer: string,
): string | undefined {
  if (node?.type !== 'CallExpression') return undefined;

  const callee = node.callee;

  const desm = callee.type === 'Identifier' &&
    isDesmJoin(scope.getBinding(callee.name));

  const pathJoin = callee.type === 'MemberExpression' &&
    !callee.computed &&
    callee.object.type === 'Identifier' &&
    callee.property.type === 'Identifier' &&
    ['join', 'resolve'].includes(callee.property.name) &&
    ['path', 'node:path'].includes(
      boundModule(scope.getBinding(callee.object.name)) ?? ''
    );

  if (!desm && !pathJoin) return undefined;

  const [base, ...parts] = node.arguments;

  const commonJsDirectory = pathJoin &&
    base?.type === 'Identifier' &&
    base.name === '__dirname' &&
    !scope.getBinding('__dirname');

  const esmDirectory = base?.type === 'MemberExpression' &&
    !base.computed &&
    base.object.type === 'MetaProperty' &&
    base.object.meta.name === 'import' &&
    base.object.property.name === 'meta' &&
    base.property.type === 'Identifier' &&
    base.property.name === (desm ? 'url' : 'dirname');

  if ((!commonJsDirectory && !esmDirectory) || !parts.length) return undefined;

  const segments: string[] = [];
  for (const part of parts) {
    if (part.type !== 'StringLiteral' ||
        path.posix.isAbsolute(part.value) ||
        part.value.includes('\\') ||
        part.value.split('/').includes('..')) return undefined;

    segments.push(part.value);
  }

  const directory = path.posix.normalize(
    path.posix.join(path.posix.dirname(importer), ...segments)
  );

  if (directory === '.' || directory === '..' ||
      directory.startsWith('../') ||
      path.posix.isAbsolute(directory)) return undefined;

  return directory;
}


function commonJsWrappedPlugin(record: ParsedFile): {
  node: Node;
  binding: Binding;
  assignment: Node;
} | undefined {
  let writes = 0;
  let result: { node: Node; binding: Binding; assignment: Node } | undefined;

  traverse(record.ast, {
    AssignmentExpression(p) {
      const left = p.node.left;
      if (left.type !== 'MemberExpression' ||
          left.computed ||
          left.object.type !== 'Identifier' ||
          left.object.name !== 'module' ||
          left.property.type !== 'Identifier' ||
          left.property.name !== 'exports') return;

      writes++;

      if (p.scope.getBinding('module') ||
          p.node.operator !== '=' ||
          !p.parentPath.isExpressionStatement() ||
          !p.parentPath.parentPath?.isProgram()) return;

      const right = p.node.right;

      if (right.type !== 'CallExpression' ||
          right.callee.type !== 'Identifier' ||
          boundModule(p.scope.getBinding(right.callee.name)) !== 'fastify-plugin' ||
          right.arguments.length !== 1 ||
          right.arguments[0]?.type !== 'Identifier') return;

      const plugin = p.scope.getBinding(right.arguments[0].name);

      if (!plugin?.constant || !plugin.path.isFunctionDeclaration()) return;

      const fn = plugin.path;
      if (fn.node.params[0]?.type !== 'Identifier') return;

      const binding = fn.scope.getBinding(fn.node.params[0].name);
      if (!binding?.constant) return;

      result = { node: fn.node, binding, assignment: p.node };
    },
  });

  return writes === 1 ? result : undefined;
}

function registrationReceiver(
  call: CallExpression,
  scope: NodePath['scope'],
): Binding | undefined {
  let current: Node = call;

  for (let depth = 0; depth < 32; depth++) {
    if (current.type !== 'CallExpression' ||
        current.callee.type !== 'MemberExpression' ||
        current.callee.computed ||
        current.callee.property.type !== 'Identifier' ||
        current.callee.property.name !== 'register') return undefined;

    const receiver: Node = current.callee.object;

    if (receiver.type === 'Identifier') {
      return scope.getBinding(receiver.name);
    }

    current = receiver;
  }

  return undefined;
}


function defaultPluginFunction(p: NodePath): NodePath | undefined {
  if (!p.isExportDefaultDeclaration()) return undefined;

  const declaration = p.get('declaration');

  if (declaration.isFunctionDeclaration() ||
      declaration.isFunctionExpression() ||
      declaration.isArrowFunctionExpression()) return declaration;

  if (!declaration.isIdentifier()) return undefined;

  const binding = p.scope.getBinding(declaration.node.name);

  if (!binding?.constant ||
      binding.kind !== 'const' ||
      !binding.path.isVariableDeclarator() ||
      (binding.path.node.end ?? Infinity) >= (p.node.start ?? -1)) return undefined;

  const initializer = binding.path.get('init');

  return initializer.isFunctionExpression() ||
    initializer.isArrowFunctionExpression() ? initializer : undefined;
}

function safeEmptyPluginOptions(binding: Binding | undefined): boolean {
  if (!binding?.constant || binding.kind !== 'param') return false;

  return binding.referencePaths.every(reference => {
    const parent = reference.parentPath;

    if (parent?.isCallExpression() &&
        emptyOptionsAssignment(parent.node, parent.scope, binding)) return true;

    if (parent?.isSpreadElement() &&
        parent.parentPath?.isObjectExpression()) return true;

    if (parent?.isMemberExpression() &&
        parent.node.object === reference.node &&
        !parent.node.computed &&
        parent.node.property.type === 'Identifier' &&
        parent.node.property.name === 'skipOverride') {
      const operation = parent.parentPath;
      return !!operation?.isUnaryExpression() &&
        operation.node.operator === 'delete';
    }

    return false;
  });
}

function autoloadOptions(
  options: Node | undefined,
  scope: NodePath['scope'],
  importer: string,
  allowDynamicOptions = false,
  emptyOptionsBinding?: Binding,
): {
  directory: string;
  directoryPrefix: boolean;
  dynamicOptions: boolean;
} | undefined {
  if (options?.type !== 'ObjectExpression') return undefined;

  const keys = new Set<string>();

  for (const item of options.properties) {
    if (item.type !== 'ObjectProperty' ||
        item.computed ||
        item.key.type !== 'Identifier' ||
        keys.has(item.key.name) ||
        !['dir', 'dirNameRoutePrefix', 'options', 'autoHooks', 'cascadeHooks'].includes(item.key.name)) {
      return undefined;
    }

    keys.add(item.key.name);
  }

  const directory = autoloadDirectory(
    property(options, 'dir'), scope, importer
  );

  if (!directory) return undefined;

  const prefix = property(options, 'dirNameRoutePrefix');
  if (prefix && prefix.type !== 'BooleanLiteral') return undefined;

  for (const key of ['autoHooks', 'cascadeHooks']) {
    const value = property(options, key);
    if (value && value.type !== 'BooleanLiteral') return undefined;
  }

  const pluginOptions = property(options, 'options');

  const staticallyEmptyOptions = pluginOptions?.type === 'ObjectExpression' &&
    pluginOptions.properties.every(item =>
      item.type === 'SpreadElement' &&
      item.argument.type === 'Identifier' &&
      !!emptyOptionsBinding &&
      scope.getBinding(item.argument.name) === emptyOptionsBinding &&
      safeEmptyPluginOptions(emptyOptionsBinding)
    );

  const copiedEmptyOptions =
    emptyOptionsAssignment(pluginOptions, scope, emptyOptionsBinding) &&
    safeEmptyPluginOptions(emptyOptionsBinding);

  const dynamicOptions =
    !!pluginOptions && !staticallyEmptyOptions && !copiedEmptyOptions;

  if (dynamicOptions && !allowDynamicOptions) return undefined;

  return {
    directory,
    directoryPrefix: prefix?.type === 'BooleanLiteral' ? prefix.value : true,
    dynamicOptions,
  };
}

function simpleAutoloadExport(record: ParsedFile): boolean {
  let exports = 0;

  for (const statement of record.ast.program.body) {
    if (statement.type === 'ExportDefaultDeclaration') {
      const declaration = statement.declaration;
      if (declaration.type !== 'FunctionDeclaration' &&
          declaration.type !== 'FunctionExpression' &&
          declaration.type !== 'ArrowFunctionExpression' &&
          declaration.type !== 'Identifier') return false;
      exports++;
      continue;
    }

    if (statement.type === 'ExpressionStatement' &&
        statement.expression.type === 'AssignmentExpression') {
      const { left, right, operator } = statement.expression;
      if (operator !== '=' ||
          left.type !== 'MemberExpression' ||
          left.computed ||
          left.object.type !== 'Identifier' ||
          left.object.name !== 'module' ||
          left.property.type !== 'Identifier' ||
          left.property.name !== 'exports' ||
          (right.type !== 'FunctionExpression' &&
           right.type !== 'ArrowFunctionExpression' &&
           !(right.type === 'CallExpression' &&
             commonJsWrappedPlugin(record)?.assignment === statement.expression))) return false;
      exports++;
      continue;
    }

    if (statement.type === 'ExportNamedDeclaration' &&
        staticAutoPrefix(statement) !== undefined) continue;

    if (statement.type === 'ImportDeclaration' ||
        statement.type === 'VariableDeclaration' ||
        statement.type === 'FunctionDeclaration' ||
        statement.type === 'TSInterfaceDeclaration' ||
        statement.type === 'TSTypeAliasDeclaration' ||
        (statement.type === 'ExportNamedDeclaration' &&
         statement.exportKind === 'type')) continue;

    return false;
  }

  return exports === 1;
}

function autoloadTargets(
  directory: string,
  files: Set<string>,
  records: Map<string, ParsedFile>,
  directoryPrefix = true,
): Array<{ target: string; prefix: string }> {
  const candidates = [...files].filter(file =>
    file.startsWith(`${directory}/`) &&
    /\.(?:js|cjs|mjs|ts)$/.test(file)
  );

  const result: Array<{ target: string; prefix: string }> = [];

  const filesByFolder = new Map<string, string[]>();

  for (const candidate of candidates) {
    const folder = path.posix.dirname(candidate);
    const entries = filesByFolder.get(folder) ?? [];
    entries.push(candidate);
    filesByFolder.set(folder, entries);
  }

  for (const target of candidates) {
    const folder = path.posix.dirname(target);
    const siblings = filesByFolder.get(folder) ?? [];

    const indexes = siblings.filter(
      file => /^index\.(?:js|cjs|mjs|ts)$/.test(path.posix.basename(file))
    );

    if (indexes.length > 1 ||
        (indexes.length === 1 && indexes[0] !== target)) continue;

    if (/^[_.]?auto_?hooks\./i.test(path.posix.basename(target))) continue;

    const record = records.get(target);
    if (!record || !simpleAutoloadExport(record)) continue;

    const relative = path.posix.relative(directory, folder);
    if (relative && !relative.split('/').every(
      segment => /^[A-Za-z0-9_-]+$/.test(segment)
    )) continue;

    const autoPrefix = record.ast.program.body
      .map(statement => staticAutoPrefix(statement))
      .find(prefix => prefix !== undefined);

    result.push({
      target,
      prefix: autoPrefix ?? (directoryPrefix && relative ? `/${relative}` : ''),
    });
  }

  return result;
}


function bootstrapLoop(binding: Binding | undefined): CallExpression | undefined {
  if (!binding?.constant || !binding.path.isFunctionDeclaration()) return undefined;

  const fn = binding.path.node;
  const [app, steps] = fn.params;

  if (fn.params.length !== 2 ||
      app?.type !== 'Identifier' ||
      steps?.type !== 'Identifier' ||
      app.name === steps.name ||
      fn.body.body.length !== 1) return undefined;

  const loop = fn.body.body[0];

  if (loop?.type !== 'ForOfStatement' ||
      loop.await ||
      loop.right.type !== 'Identifier' ||
      loop.right.name !== steps.name ||
      loop.left.type !== 'VariableDeclaration' ||
      loop.left.kind !== 'const' ||
      loop.left.declarations.length !== 1) return undefined;

  const step = loop.left.declarations[0]?.id;

  if (step?.type !== 'Identifier' ||
      step.name === app.name ||
      step.name === steps.name) return undefined;

  const body = loop.body.type === 'BlockStatement'
    ? loop.body.body.length === 1 ? loop.body.body[0] : undefined
    : loop.body;

  if (body?.type !== 'ExpressionStatement') return undefined;

  const call = body.expression.type === 'AwaitExpression'
    ? body.expression.argument
    : body.expression;

  if (call.type !== 'CallExpression' ||
      call.callee.type !== 'Identifier' ||
      call.callee.name !== step.name ||
      call.arguments.length !== 1 ||
      call.arguments[0]?.type !== 'Identifier' ||
      call.arguments[0].name !== app.name) return undefined;

  return call;
}

function safeBootstrapReads(
  binding: Binding,
  visited = new Set<Binding>(),
  budget = { remaining: 256 },
): boolean {
  if (--budget.remaining < 0 ||
      !binding.constant ||
      binding.kind !== 'const' ||
      visited.has(binding) ||
      visited.size >= 16 ||
      binding.referencePaths.length > 64) return false;

  visited.add(binding);

  if (!binding.path.isVariableDeclarator() ||
      binding.path.parentPath?.parentPath?.isExportNamedDeclaration()) return false;

  return binding.referencePaths.every(reference => {
    if (--budget.remaining < 0) return false;
    let current: NodePath = reference;

    if (current.parentPath?.isMemberExpression() &&
        current.parentPath.node.object === current.node &&
        !current.parentPath.node.computed &&
        current.parentPath.node.property.type === 'Identifier') {
      current = current.parentPath;
    }

    while (current.parentPath?.isConditionalExpression() &&
           (current.parentPath.node.consequent === current.node ||
            current.parentPath.node.alternate === current.node)) {
      current = current.parentPath;
    }

    const parent = current.parentPath;

    if (parent?.isCallExpression() &&
        parent.node.arguments[1] === current.node &&
        parent.node.callee.type === 'Identifier') {
      return !!bootstrapLoop(
        parent.scope.getBinding(parent.node.callee.name)
      );
    }

    if (parent?.isVariableDeclarator() &&
        parent.node.init === current.node &&
        parent.node.id.type === 'Identifier') {
      const alias = parent.scope.getBinding(parent.node.id.name);
      return !!alias && safeBootstrapReads(alias, new Set(visited), budget);
    }

    return false;
  });
}

function bootstrapImports(
  node: Node | null | undefined,
  scope: NodePath['scope'],
  visited = new Set<Binding>(),
  budget = { remaining: 256 },
): Binding[] | undefined {
  if (!node || visited.size >= 16 || --budget.remaining < 0) return undefined;

  if (node.type === 'ArrayExpression') {
    const imports: Binding[] = [];

    for (const element of node.elements) {
      if (element?.type !== 'Identifier') return undefined;

      const binding = scope.getBinding(element.name);
      if (!binding?.constant || !binding.path.isImportSpecifier()) return undefined;

      const declaration = binding.path.parentPath;

      if (!declaration?.isImportDeclaration() ||
          declaration.node.importKind === 'type' ||
          binding.path.node.importKind === 'type') return undefined;

      imports.push(binding);
    }

    return imports;
  }

  if (node.type === 'ConditionalExpression') {
    const left = bootstrapImports(node.consequent, scope, new Set(visited), budget);
    const right = bootstrapImports(node.alternate, scope, new Set(visited), budget);

    return left && right ? [...new Set([...left, ...right])] : undefined;
  }

  if (node.type === 'Identifier') {
    const binding = scope.getBinding(node.name);

    if (!binding ||
        visited.has(binding) ||
        !safeBootstrapReads(binding) ||
        !binding.path.isVariableDeclarator() ||
        (binding.path.node.end ?? Infinity) >= (node.start ?? -1)) return undefined;

    visited.add(binding);

    return bootstrapImports(binding.path.node.init, binding.path.scope, visited, budget);
  }

  if (node.type === 'MemberExpression' &&
      !node.computed &&
      node.object.type === 'Identifier' &&
      node.property.type === 'Identifier') {
    const binding = scope.getBinding(node.object.name);

    if (!binding ||
        visited.has(binding) ||
        !safeBootstrapReads(binding) ||
        !binding.path.isVariableDeclarator() ||
        (binding.path.node.end ?? Infinity) >= (node.start ?? -1)) return undefined;

    const object = binding.path.node.init;

    if (object?.type !== 'ObjectExpression' ||
        object.properties.some(item =>
          item.type !== 'ObjectProperty' ||
          item.computed ||
          item.key.type !== 'Identifier'
        )) return undefined;

    const key = node.property.name;
    const matches = object.properties.filter(item =>
      item.type === 'ObjectProperty' &&
      item.key.type === 'Identifier' &&
      item.key.name === key
    );

    if (matches.length !== 1) return undefined;

    visited.add(binding);

    return bootstrapImports(
      property(object, key), binding.path.scope, visited, budget
    );
  }

  return undefined;
}

function collectImportedPlugins(records: ParsedFile[], diagnostics: Diagnostic[], tsPaths?: TsPaths, discoveredFiles?: string[], cliEntry?: {
  target: string;
  filePath: string;
}): Map<string, ImportedPlugin[]> {
  const files = new Set(records.map(record => record.file.split(path.sep).join('/')));
  const recordsByFile = new Map(records.map(record => [record.file.split(path.sep).join('/'), record]));
  const autoloadFiles = new Set((discoveredFiles ?? [...files]).map(file => file.split(path.sep).join('/')));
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
  const wrappedRoots = new Map<string, ImportedPlugin[]>();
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
        if (p.node.id.type !== 'Identifier' || p.node.init?.type !== 'CallExpression') return;
        const callee = p.node.init.callee;
        const factory = callee.type === 'Identifier'
          ? p.scope.getBinding(callee.name) : undefined;
        const directRequire = callee.type === 'CallExpression' &&
          callee.callee.type === 'Identifier' &&
          callee.callee.name === 'require' &&
          !p.scope.getBinding('require') &&
          callee.arguments.length === 1 &&
          callee.arguments[0]?.type === 'StringLiteral' &&
          callee.arguments[0].value === 'fastify';
        const instance = p.scope.getBinding(p.node.id.name);
        if ((!directRequire && (!factory || !factories.has(factory))) ||
            !instance?.constant) return;
        const options = p.node.init.arguments[0];
        const head = options?.type === 'ObjectExpression' ? property(options, 'exposeHeadRoutes') : undefined;
        const spread = options?.type === 'ObjectExpression' && options.properties.some(item => item.type !== 'ObjectProperty' || item.computed);
        instances.set(instance, !options || (options.type === 'ObjectExpression' && !head && !spread) ? true : head?.type === 'BooleanLiteral' && !spread ? head.value : undefined);
      },
    });
    traverse(record.ast, {
      CallExpression(p: NodePath<CallExpression>) {
        const call = p.node;

        if (call.callee.type === 'Identifier' &&
            call.arguments.length === 2 &&
            call.arguments[0]?.type === 'Identifier') {

          const loop = bootstrapLoop(p.scope.getBinding(call.callee.name));
          const instance = p.scope.getBinding(call.arguments[0].name);

          if (loop &&
              instance &&
              instances.has(instance) &&
              instance.path.getFunctionParent()?.node === p.getFunctionParent()?.node &&
              (instance.path.node.end ?? Infinity) < (call.start ?? -1)) {

            const imports = bootstrapImports(call.arguments[1], p.scope);

            if (!imports) {
              diagnostics.push(createDiagnostic('MT-R005', {
                feature: 'bootstrap route array cannot be statically resolved'
              }, {
                file: record.display,
                line: call.loc?.start.line ?? 1
              }));
              return;
            }

            const resolved = new Map<string, { target: string; exportName: string }>();

            for (const binding of imports) {
              if (!binding.path.isImportSpecifier()) continue;

              const declaration = binding.path.parentPath;
              if (!declaration?.isImportDeclaration()) continue;

              const imported = binding.path.node.imported;
              const exportName = imported.type === 'Identifier'
                ? imported.name : imported.value;

              const target = relativeImportTarget(
                record.file.split(path.sep).join('/'),
                declaration.node.source.value,
                files,
                tsPaths
              );

              if (!target) continue;

              const plugin = followReexports(target, exportName);
              if (plugin) resolved.set(
                `${plugin.target}:${plugin.exportName}`, plugin
              );
            }

            for (const plugin of resolved.values()) {
              const entry: ImportedPlugin = {
                ...plugin,
                prefix: '',
                conditionalMount: true,
                headEnabled: undefined,
                mounts: [
                  { filePath: record.display, line: call.loc?.start.line ?? 1 },
                  { filePath: record.display, line: loop.loc?.start.line ?? 1 }
                ],
                ancestors: [],
              };

              registrations.set(entry.target, [
                ...(registrations.get(entry.target) ?? []), entry
              ]);
            }

            diagnostics.push(createDiagnostic('MT-R005', {
              feature: 'bootstrap route registration is statically inferred and uncertain'
            }, {
              file: record.display,
              line: call.loc?.start.line ?? 1
            }));

            return;
          }
        }

        if (call.callee.type !== 'MemberExpression' || call.callee.computed || call.callee.object.type !== 'Identifier' || call.callee.property.type !== 'Identifier' || call.callee.property.name !== 'register') return;
        const conditionalMount = !!p.findParent(parent => parent.isIfStatement() || parent.isConditionalExpression() || parent.isLogicalExpression() || parent.isSwitchCase() || parent.isTryStatement() || parent.isLoop());
        const instance = p.scope.getBinding(call.callee.object.name);
        if (!instance || !instances.has(instance)) return;

        const pluginArg = call.arguments[0];
        const pluginBinding = pluginArg?.type === 'Identifier'
          ? p.scope.getBinding(pluginArg.name) : undefined;

        if (isAutoload(boundModule(pluginBinding))) {
          if (instance.path.getFunctionParent()?.node !== p.getFunctionParent()?.node ||
              (instance.path.node.end ?? Infinity) >= (call.start ?? -1)) return;

          const config = autoloadOptions(
            call.arguments[1], p.scope,
            record.file.split(path.sep).join('/')
          );

          if (!config) return;

          for (const { target, prefix } of autoloadTargets(
            config.directory, autoloadFiles, recordsByFile,
            config.directoryPrefix
          )) {
            const entry: ImportedPlugin = {
              target,
              exportName: 'default',
              prefix,
              headEnabled: undefined,
              conditionalMount: true,
              mounts: [{ filePath: record.display, line: call.loc?.start.line ?? 1 }],
              ancestors: [],
            };

            registrations.set(target, [...(registrations.get(target) ?? []), entry]);
          }

          return;
        }


        if (pluginArg?.type === 'CallExpression' &&
            pluginArg.callee.type === 'Identifier' &&
            boundModule(p.scope.getBinding(pluginArg.callee.name)) === 'fastify-plugin' &&
            pluginArg.arguments.length === 1 &&
            pluginArg.arguments[0]?.type === 'Identifier' &&
            call.arguments.length === 1 &&
            (instance.path.node.end ?? Infinity) < (call.start ?? -1)) {

          const imported = p.scope.getBinding(pluginArg.arguments[0].name);

          if (imported?.constant &&
              imported.referencePaths.length === 1 &&
              imported.path.isImportDefaultSpecifier()) {

            const declaration = imported.path.parentPath;

            if (declaration?.isImportDeclaration() &&
                declaration.node.importKind !== 'type') {

              const target = relativeImportTarget(
                record.file.split(path.sep).join('/'),
                declaration.node.source.value,
                files,
                tsPaths
              );

              const resolved = target ? followReexports(target, 'default') : undefined;

              if (resolved) {
                const entry: ImportedPlugin = {
                  ...resolved,
                  prefix: '',
                  headEnabled: undefined,
                  conditionalMount: true,
                  emptyOptions: true,
                  mounts: [{
                    filePath: record.display,
                    line: call.loc?.start.line ?? 1
                  }],
                  ancestors: [],
                };

                registrations.set(entry.target, [
                  ...(registrations.get(entry.target) ?? []), entry
                ]);

                return;
              }
            }
          }
        }

        const resolvedExport = importedTarget(p, record);
        if (!resolvedExport) return;

        const wrappedRecord = recordsByFile.get(resolvedExport.target);

        if (resolvedExport.exportName === 'default' &&
            wrappedRecord &&
            call.arguments[1]?.type === 'Identifier' &&
            instance.path.getFunctionParent()?.node === p.getFunctionParent()?.node &&
            (instance.path.node.end ?? Infinity) < (call.start ?? -1) &&
            commonJsWrappedPlugin(wrappedRecord)) {
          const entry: ImportedPlugin = {
            ...resolvedExport,
            prefix: '',
            headEnabled: undefined,
            conditionalMount: true,
            mounts: [{ filePath: record.display, line: call.loc?.start.line ?? 1 }],
            ancestors: [],
          };

          wrappedRoots.set(entry.target, [
            ...(wrappedRoots.get(entry.target) ?? []), entry
          ]);
          return;
        }

        if (p.getFunctionParent()) return;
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

  // Discover autoload calls in explicitly registered CommonJS wrappers.
  // Equivalent uncertain entry points retain one deterministic mount chain.
  for (const [target, roots] of wrappedRoots) {
    if (registrations.has(target)) continue;

    const record = recordsByFile.get(target);
    if (!record) continue;

    const context = commonJsWrappedPlugin(record);
    if (!context) continue;

    const root = roots[0]!;
    registrations.set(target, [root]);

    if (roots.length > 1) {
      diagnostics.push(createDiagnostic('MT-R005', {
        feature: 'multiple uncertain wrapped-plugin entry points; showing one mount chain'
      }, {
        file: root.mounts[0]!.filePath,
        line: root.mounts[0]!.line
      }));
    }

    traverse(record.ast, {
      CallExpression(p: NodePath<CallExpression>) {
        const call = p.node;

        if (p.getFunctionParent()?.node !== context.node ||
            registrationReceiver(call, p.scope) !== context.binding) return;

        const arg = call.arguments[0];

        if (arg?.type !== 'Identifier' ||
            !isAutoload(boundModule(p.scope.getBinding(arg.name)))) return;

        const config = autoloadOptions(
          call.arguments[1], p.scope, target, true
        );

        if (!config) return;

        for (const candidate of autoloadTargets(
          config.directory, autoloadFiles, recordsByFile,
          config.directoryPrefix
        )) {
          if (candidate.target === target) continue;

          const entry: ImportedPlugin = {
            target: candidate.target,
            exportName: 'default',
            prefix: config.dynamicOptions
              ? `/<autoload-options.prefix>${candidate.prefix}`
              : candidate.prefix,
            dynamicPrefix: config.dynamicOptions,
            headEnabled: undefined,
            conditionalMount: true,
            mounts: [
              ...root.mounts,
              { filePath: record.display, line: call.loc?.start.line ?? 1 }
            ],
            ancestors: [target],
          };

          registrations.set(entry.target, [
            ...(registrations.get(entry.target) ?? []), entry
          ]);
        }

        diagnostics.push(createDiagnostic('MT-R005', {
          feature: 'autoload discovery through wrapped plugin is uncertain'
        }, {
          file: record.display,
          line: call.loc?.start.line ?? 1
        }));
      },
    });
  }

  if (cliEntry &&
      recordsByFile.has(cliEntry.target) &&
      !registrations.has(cliEntry.target)) {

    const entry: ImportedPlugin = {
      target: cliEntry.target,
      exportName: 'default',
      prefix: '',
      headEnabled: undefined,
      conditionalMount: true,
      emptyOptions: true,
      mounts: [{ filePath: cliEntry.filePath, line: 1 }],
      ancestors: [],
    };

    registrations.set(entry.target, [entry]);

    diagnostics.push(createDiagnostic('MT-R005', {
      feature: 'Fastify CLI entry point is statically inferred and uncertain'
    }, {
      file: cliEntry.filePath,
      line: 1
    }));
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
        const fn = defaultPluginFunction(p);
        if (!fn || !(fn.isFunctionDeclaration() || fn.isFunctionExpression() || fn.isArrowFunctionExpression()) || fn.node.params[0]?.type !== 'Identifier') return;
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

        const arg = call.arguments[0];

        if (arg?.type === 'Identifier' &&
            isAutoload(boundModule(p.scope.getBinding(arg.name)))) {

          const fn = p.getFunctionParent();
          const parameter = fn?.node.params[1];

          const emptyOptionsBinding = parent.emptyOptions &&
            parameter?.type === 'Identifier'
            ? fn?.scope.getBinding(parameter.name)
            : undefined;

          const config = autoloadOptions(
            call.arguments[1],
            p.scope,
            parent.target,
            true,
            emptyOptionsBinding
          );

          if (!config) return;

          for (const candidate of autoloadTargets(
            config.directory,
            autoloadFiles,
            recordsByFile,
            config.directoryPrefix
          )) {
            if (candidate.target === parent.target ||
                parent.ancestors.includes(candidate.target)) continue;

            const prefix = config.dynamicOptions
              ? `/<autoload-options.prefix>${candidate.prefix}`
              : candidate.prefix;

            const entry: ImportedPlugin = {
              target: candidate.target,
              exportName: 'default',
              prefix: `${parent.prefix}${prefix}`,
              dynamicPrefix: parent.dynamicPrefix || config.dynamicOptions,
              headEnabled: undefined,
              conditionalMount: true,
              mounts: [
                ...parent.mounts,
                { filePath: record.display, line: call.loc?.start.line ?? 1 }
              ],
              ancestors: [...parent.ancestors, parent.target],
            };

            registrations.set(entry.target, [
              ...(registrations.get(entry.target) ?? []), entry
            ]);

            queue.push(entry);
          }

          diagnostics.push(createDiagnostic('MT-R005', {
            feature: 'nested autoload routes are statically inferred and uncertain'
          }, {
            file: record.display,
            line: call.loc?.start.line ?? 1
          }));

          return;
        }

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

async function filesIn(root: string, dir = ''): Promise<string[]> {
  const result: string[] = [];
  for (const entry of (await fs.readdir(path.join(root, dir), { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory() && !['node_modules', '.git', 'dist', 'build', 'coverage', '.worktrees'].includes(entry.name)) result.push(...await filesIn(root, relative));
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

export async function scanFastify(root: string): Promise<ApiModel> {
  const absoluteRoot = path.resolve(root);
  const rootDisplay = path.relative(process.cwd(), absoluteRoot).split(path.sep).join('/') || '.';
  let projectName = path.basename(absoluteRoot);
  let testDirectory: string | undefined;
  let cliEntry: string | undefined;

  try {
    const manifest = JSON.parse(await readBoundedFile(
      path.join(absoluteRoot, 'package.json'), 'manifest', CONFIG_FILE_BYTES
    )) as FastifyManifest;

    projectName = manifest.name || projectName;
    cliEntry = fastifyCliEntry(manifest);

    const declared = manifest.directories?.test;

    if (typeof declared === 'string' &&
        !path.posix.isAbsolute(declared) &&
        !declared.includes('\\\\') &&
        !declared.split('/').includes('..')) {

      const normalized = path.posix.normalize(declared).replace(/\/+$/, '');

      if (normalized && normalized !== '.') {
        testDirectory = normalized;
      }
    }
  } catch { /* optional manifest */ }
  const routes: Route[] = [];
  const diagnostics: Diagnostic[] = [];
  diagnostics.push(createDiagnostic('MT-R005', { feature: 'Fastify route discovery is incomplete: plugin registrations and dynamic declarations may hide routes' }, { file: rootDisplay }));
  const records: ParsedFile[] = [];
  const discoveredFiles = (await filesIn(absoluteRoot)).filter(file =>
    !testDirectory ||
    !file.split(path.sep).join('/').startsWith(`${testDirectory}/`)
  );
  for (const file of discoveredFiles) {
    const display = path.join(rootDisplay, file).split(path.sep).join('/');
    let source: string;
    try { source = await readBoundedFile(path.join(absoluteRoot, file), 'source', CONFIG_FILE_BYTES); }
    catch (error) { diagnostics.push(createDiagnostic('MT-P001', { file: display, reason: (error as Error).message })); continue; }
    let ast;
    try { ast = parse(source, { sourceType: 'unambiguous', plugins: ['typescript', 'jsx'] }); }
    catch (error) { diagnostics.push(createDiagnostic('MT-P001', { file: display, reason: (error as Error).message })); continue; }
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
  const importedPlugins = collectImportedPlugins(
    records, diagnostics, tsPaths, discoveredFiles,
    cliEntry ? {
      target: cliEntry,
      filePath: path.join(rootDisplay, 'package.json').split(path.sep).join('/')
    } : undefined
  );
  for (const { file, source, display, ast } of records) {
    const factories = new Set<Binding>();
    const instances = new Map<Binding, boolean | undefined>();
    const pluginContexts = new Map<Binding, { prefix: string; chain: Array<{ filePath: string; line: number }>; functionNode: Node; dynamicPrefix?: boolean; conditionalMount?: boolean }>();
    const repeatedContexts = new Map<Binding, ImportedPlugin[]>();
    traverse(ast, {
      ImportDeclaration(p) { if (p.node.source.value === 'fastify' && p.node.importKind !== 'type') for (const s of p.node.specifiers) if (s.type === 'ImportDefaultSpecifier' || s.type === 'ImportNamespaceSpecifier' || (s.type === 'ImportSpecifier' && s.importKind !== 'type' && s.imported.type === 'Identifier' && s.imported.name === 'fastify')) { const b = p.scope.getBinding(s.local.name); if (b) factories.add(b); } },
      VariableDeclarator(p) {
        if (p.node.id.type !== 'Identifier' || p.node.init?.type !== 'CallExpression') return;
        const init = p.node.init;
        if (init.callee.type === 'Identifier' && init.callee.name === 'require' && init.arguments[0]?.type === 'StringLiteral' && init.arguments[0].value === 'fastify') { const b = p.scope.getBinding(p.node.id.name); if (b) factories.add(b); }
      },
    });
    traverse(ast, {
      VariableDeclarator(p) {
        if (p.node.id.type !== 'Identifier' || p.node.init?.type !== 'CallExpression') return;
        const call = p.node.init;
        const factory = call.callee.type === 'Identifier' ? p.scope.getBinding(call.callee.name) : undefined;
        const directRequire = call.callee.type === 'CallExpression' && call.callee.callee.type === 'Identifier' && call.callee.callee.name === 'require' && call.callee.arguments[0]?.type === 'StringLiteral' && call.callee.arguments[0].value === 'fastify';
        if ((!factory || !factories.has(factory)) && !directRequire) return;
        const binding = p.scope.getBinding(p.node.id.name);
        const options = call.arguments[0];
        const value = options?.type === 'ObjectExpression' ? property(options, 'exposeHeadRoutes') : undefined;
        const hasSpread = options?.type === 'ObjectExpression' && options.properties.some(item => item.type === 'SpreadElement');
        const enabled = !options || (options.type === 'ObjectExpression' && !value && !hasSpread) ? true : value?.type === 'BooleanLiteral' && !hasSpread ? value.value : undefined;
        if (binding) instances.set(binding, enabled);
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
          const fn: NodePath = defaultPluginFunction(p) ?? p.get('declaration');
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

          if (fn.isCallExpression()) {
            const wrapped = commonJsWrappedPlugin({ file, source, display, ast });
            if (!wrapped || wrapped.assignment !== p.node) return;

            instances.set(wrapped.binding, imports[0]!.headEnabled);
            pluginContexts.set(wrapped.binding, {
              prefix: '',
              chain: imports[0]!.mounts,
              functionNode: wrapped.node,
              conditionalMount: true,
            });
            return;
          }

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
    const parameterIndex = collectFastifyParams(ast, display);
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
          if (pluginBinding?.constant && (isAutoload(importPath) || isAutoload(requirePath))) {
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
          if (factories.size > 0) diagnostics.push(createDiagnostic('MT-R005', { feature: 'route receiver cannot be resolved; routes may be missing' }, { file: display, line: call.loc?.start.line ?? 1, column: call.loc?.start.column }));
          return;
        }
        const line = call.loc?.start.line ?? 1;
        const column = call.loc?.start.column ?? 0;
        const warn = (feature: string) => diagnostics.push(createDiagnostic('MT-R005', { feature }, { file: display, line, column }));
        const obj = method === 'ROUTE' && call.arguments[0]?.type === 'ObjectExpression' ? call.arguments[0] : undefined;
        const pathNode = obj ? property(obj, 'url') ?? property(obj, 'path') : call.arguments[0];
        const methodNode = obj ? property(obj, 'method') : undefined;
        let routeMethods: string[] = method === 'ALL' ? [...methods] : [method];
        let methodUncertain = false;
        if (method === 'ALL') warn('all() also registers QUERY and TRACE, which the model cannot represent');
        if (method === 'ROUTE') {
          const nodes = methodNode?.type === 'ArrayExpression' ? methodNode.elements : [methodNode];
          routeMethods = nodes.map(n => resolveString(n, p.scope)?.toUpperCase()).filter((v): v is string => !!v && methods.has(v));
          if (!obj || !nodes.length || routeMethods.length !== nodes.length) { methodUncertain = true; warn('dynamic or unsupported route method'); }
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
        const conditional = p.findParent(parent => parent.isIfStatement() || parent.isConditionalExpression() || parent.isLoop());
        if (conditional) warn('conditional or loop route registration may not execute');
        const handler = obj ? property(obj, 'handler') : call.arguments[call.arguments.length - 1];
        let handlerNode: Node | undefined;
        if (handler?.type === 'FunctionExpression' || handler?.type === 'ArrowFunctionExpression') handlerNode = handler;
        else if (handler?.type === 'Identifier') {
          const handlerBinding = p.scope.getBinding(handler.name);
          if (handlerBinding?.path.isFunctionDeclaration()) handlerNode = handlerBinding.path.node;
          else if (handlerBinding?.constant && handlerBinding.path.isVariableDeclarator()) {
            const init = handlerBinding.path.node.init;
            if (init?.type === 'FunctionExpression' || init?.type === 'ArrowFunctionExpression') handlerNode = init;
          }
        }
        if (!handlerNode) {
          diagnostics.push(createDiagnostic('MT-I001', { reason: 'Fastify handler could not be statically resolved' }, { file: display, line, column }));
        }
        const handlerLocation = handlerNode?.loc?.start;
        const declaredParams = extractFastifySchemaParams(options, display, p.scope);
        const middleware = extractFastifyMiddleware(options);
        const auth = inferFastifyAuth(options, p.scope, display);
        const paramHandlerBinding = handler?.type === 'Identifier'
          ? p.scope.getBinding(handler.name)
          : undefined;
        const trustworthyHandler = handler?.type !== 'Identifier' ||
          (paramHandlerBinding?.constant &&
            (paramHandlerBinding.path.isFunctionDeclaration() ||
              (paramHandlerBinding.kind === 'const' &&
                (paramHandlerBinding.path.node.end ?? Infinity) <
                (call.start ?? -1))));
        const inferredParams = handlerNode && trustworthyHandler
          ? parameterIndex.get(handlerNode) ?? []
          : [];
        const staticRead =
          discoveredFiles.length === 1 &&
          records.length === 1 &&
          !context &&
          !conditional &&
          hasStaticReadEvidence(ast, call);
        for (const routeMethod of routeMethods) for (const routePath of routePaths) {
          const endpoint: Endpoint = { id: generateEndpointId(routeMethod, routePath), method: routeMethod as HttpMethod, path: routePath, ...(context ? { mountChain: context.chain } : {}), ...(handlerLocation ? { description: `Handler: ${display}:${handlerLocation.line}:${handlerLocation.column}` } : {}), auth, effect: staticRead ? 'read' : 'unknown', ...(staticRead ? {
            effectEvidence: {
              filePath: display,
              line: handlerLocation?.line ?? line,
              signal: 'fastify:static-literal-response',
            },
          } : {}), params: mergeFastifyParams([...(resolved === undefined ? '' : context?.dynamicPrefix ? localPath : routePath).matchAll(/:([A-Za-z0-9_]+)/g)].map(match => ({ name: match[1]!, in: 'path', required: true, provenance: { kind: 'literal', filePath: display, line, column } })), inferredParams, declaredParams), responses: [], middleware, provenance: { kind: resolved === undefined || context?.dynamicPrefix ? 'unresolved' : pathNode.type === 'StringLiteral' ? 'literal' : 'resolved', filePath: display, line, column }, confidence: resolved === undefined || context?.dynamicPrefix || context?.conditionalMount || special || conditional || hasSpread || methodUncertain ? 'uncertain' : 'confirmed', confidenceReason: resolved === undefined || context?.dynamicPrefix || methodUncertain ? 'MT-R003' : context?.conditionalMount || special || conditional || hasSpread ? 'MT-R005' : null };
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
