import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  CONFIG_FILE_BYTES,
  createDiagnostic,
  generateEndpointId,
  readBoundedFile,
  sortEndpoints,
  type ApiModel,
  type Diagnostic,
  type Effect,
  type Endpoint,
  type HttpMethod,
} from '@mantis/core';
import { parseSource } from '@mantis/parser-wasm';
import {
  decodeStringLiteral,
  extractKwarg,
  parsePythonFile,
  splitArguments,
  type PythonClass,
  type PythonDecorator,
  type PythonFunction,
  type PythonParsedFile,
} from './python-parser.js';
import { SchemaRegistry } from './schemas.js';
import { extractHooks, resolveRouteAuth } from './auth.js';
import { extractHandlerInputs } from './inputs.js';

const METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']);

export interface FileRecord {
  relative: string;
  display: string;
  source: string;
  lines: string[];
  parsed: PythonParsedFile;
}

export interface BlueprintRecord {
  receiver: string;
  name: string;
  prefix: string;
  file: FileRecord;
  line: number;
}

export interface RouteCandidate {
  receiver: string;
  path: string;
  methods: HttpMethod[];
  line: number;
  fn?: PythonFunction;
  cls?: PythonClass;
  handlerName?: string;
  isDynamic: boolean;
  rawExpression?: string;
  hasSubdomain?: boolean;
  file: FileRecord;
  decorators: PythonDecorator[];
}

async function walk(root: string, relative = ''): Promise<string[]> {
  const entries = await fs.readdir(path.join(root, relative), { withFileTypes: true }).catch(() => [] as import('node:fs').Dirent[]);
  const files: string[] = [];
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const child = path.join(relative, entry.name);
    if (entry.isDirectory() && !['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', '.worktrees'].includes(entry.name)) {
      files.push(...(await walk(root, child)));
    } else if (entry.isFile() && entry.name.endsWith('.py')) {
      files.push(child);
    }
  }
  return files;
}

function pathJoin(...parts: string[]): string {
  const p = parts
    .filter(Boolean)
    .join('/')
    .replace(/\/+/g, '/');
  return p ? (p.startsWith('/') ? p : `/${p}`) : '/';
}

function parseMethods(rawMethods?: string): HttpMethod[] {
  if (!rawMethods) return ['GET'];
  const matches = [...rawMethods.matchAll(/['"]([A-Za-z]+)['"]/g)]
    .map((m) => m[1]!.toUpperCase())
    .filter((m): m is HttpMethod => METHODS.has(m as HttpMethod));
  return matches.length ? [...new Set(matches)] : ['GET'];
}

function inferEffect(body: string): Effect {
  if (/\.(?:delete|remove|unlink|destroy|drop)\s*\(/.test(body)) return 'destructive';
  if (/\.(?:create|insert|update|save|commit|add)\s*\(/.test(body)) return 'write';
  return 'read';
}

export async function scanFlask(root: string): Promise<ApiModel> {
  const absolute = path.resolve(root);
  const diagnostics: Diagnostic[] = [];
  const records: FileRecord[] = [];

  // 1. Read and parse Python files
  for (const relative of await walk(absolute)) {
    try {
      const fullPath = path.join(absolute, relative);
      const source = await readBoundedFile(fullPath, 'source', CONFIG_FILE_BYTES);
      const display = path.join(path.relative(process.cwd(), absolute), relative).split(path.sep).join('/') || relative;

      // Tree-sitter WASM check for MT-P001 syntax errors
      const wasmParsed = await parseSource('python', display, source);
      for (const error of wasmParsed.errors) {
        diagnostics.push(createDiagnostic('MT-P001', { file: display, reason: error.reason }, { file: display, line: error.line, column: error.column }));
      }

      const parsed = parsePythonFile(display, source);
      records.push({
        relative: relative.split(path.sep).join('/'),
        display,
        source,
        lines: source.split('\n'),
        parsed,
      });
    } catch {
      diagnostics.push(createDiagnostic('MT-P001', { file: relative, reason: 'unable to read source' }));
    }
  }

  const schemaRegistry = new SchemaRegistry(records.map((r) => r.parsed));
  const hooks = extractHooks(records.map((r) => r.parsed));

  // 2. Discover Blueprints
  const blueprints = new Map<string, BlueprintRecord>();
  for (const rec of records) {
    for (const assign of rec.parsed.assignments) {
      if (assign.callName === 'Blueprint' && assign.rawArgs) {
        const bpName = assign.name;
        const prefixArg = extractKwarg(assign.rawArgs, 'url_prefix');
        const prefix = prefixArg ? decodeStringLiteral(prefixArg) ?? '' : '';
        blueprints.set(bpName, {
          receiver: bpName,
          name: bpName,
          prefix,
          file: rec,
          line: assign.line,
        });
      }
    }
  }

  // 3. Blueprint registration prefixes & hierarchies (supports multi-level nesting and static loops)
  const blueprintPrefixes = new Map<string, string>();
  for (const [name, bp] of blueprints) {
    blueprintPrefixes.set(name, bp.prefix);
  }

  const bpRegistrations: Array<{ parent: string; child: string; override?: string; line: number; file: FileRecord }> = [];
  for (const rec of records) {
    // Check static loop unrolling: for bp in [bp1, bp2]: app.register_blueprint(bp)
    const loopMatches = rec.source.matchAll(/for\s+([A-Za-z_]\w*)\s+in\s+\[([^\]]+)\]\s*:\s*\n\s*([A-Za-z_]\w*)\.register_blueprint\s*\(\s*\1([^\n)]*)\)/g);
    const loopLines = new Set<number>();
    for (const lm of loopMatches) {
      const parent = lm[3]!;
      const items = lm[2]!.split(',').map((s) => s.trim()).filter(Boolean);
      const overrideArg = extractKwarg(lm[4] ?? '', 'url_prefix');
      const override = overrideArg ? decodeStringLiteral(overrideArg) : undefined;
      const line = rec.source.slice(0, lm.index ?? 0).split('\n').length;
      loopLines.add(line + 1);
      for (const item of items) {
        if (blueprints.has(item)) {
          bpRegistrations.push({ parent, child: item, override, line, file: rec });
        }
      }
    }

    for (const call of rec.parsed.calls) {
      if (call.method === 'register_blueprint' && !loopLines.has(call.line)) {
        const args = splitArguments(call.rawArgs);
        const childBpName = args[0]?.trim();
        const overrideArg = extractKwarg(call.rawArgs, 'url_prefix');
        const overridePrefix = overrideArg ? decodeStringLiteral(overrideArg) : undefined;

        if (childBpName && blueprints.has(childBpName)) {
          bpRegistrations.push({
            parent: call.receiver || 'app',
            child: childBpName,
            override: overridePrefix,
            line: call.line,
            file: rec,
          });
        } else if (childBpName && !blueprints.has(childBpName)) {
          diagnostics.push(
            createDiagnostic('MT-R003', { rawExpression: `register_blueprint(${childBpName})` }, { file: rec.display, line: call.line })
          );
        }
      }
    }
  }

  // Multi-pass prefix resolution for nested blueprints (up to 10 levels)
  const parentMap = new Map<string, { parent: string; override?: string }>();
  for (const reg of bpRegistrations) {
    parentMap.set(reg.child, { parent: reg.parent, override: reg.override });
  }

  const resolveBpPrefix = (name: string, visited = new Set<string>()): string => {
    if (visited.has(name)) return '';
    visited.add(name);
    const own = blueprints.get(name)?.prefix ?? '';
    const reg = parentMap.get(name);
    if (!reg) return own;
    const parentPrefix = resolveBpPrefix(reg.parent, visited);
    const effectiveOwn = reg.override !== undefined ? reg.override : own;
    return pathJoin(parentPrefix, effectiveOwn);
  };

  for (const name of blueprints.keys()) {
    blueprintPrefixes.set(name, resolveBpPrefix(name));
  }

  // 4. Discover routes
  const candidates: RouteCandidate[] = [];

  for (const rec of records) {
    // 4a. Decorator routes on functions
    for (const [fnName, fn] of rec.parsed.functions) {
      // Find all route-style decorators on this function
      const routeDecs = fn.decorators.filter((d) =>
        ['route', 'get', 'post', 'put', 'delete', 'patch', 'options', 'head'].includes(d.method)
      );

      for (const dec of routeDecs) {
        const rawPathArg = splitArguments(dec.rawArgs)[0]?.trim();
        const literalPath = rawPathArg ? decodeStringLiteral(rawPathArg) : undefined;
        const isDynamic = !literalPath;

        let routeMethods: HttpMethod[] = ['GET'];
        if (dec.method === 'route') {
          const methodsArg = extractKwarg(dec.rawArgs, 'methods');
          routeMethods = parseMethods(methodsArg);
        } else {
          routeMethods = [dec.method.toUpperCase() as HttpMethod];
        }

        const subdomainArg = extractKwarg(dec.rawArgs, 'subdomain');

        candidates.push({
          receiver: dec.receiver || 'app',
          path: literalPath ?? (rawPathArg || '/'),
          methods: routeMethods,
          line: dec.line,
          fn,
          handlerName: fnName,
          isDynamic,
          rawExpression: isDynamic ? rawPathArg : undefined,
          hasSubdomain: Boolean(subdomainArg),
          file: rec,
          decorators: fn.decorators,
        });
      }
    }

    // 4b. app.add_url_rule(...) calls
    for (const call of rec.parsed.calls) {
      if (call.method === 'add_url_rule') {
        const args = splitArguments(call.rawArgs);
        const rawPathArg = args[0]?.trim();
        const literalPath = rawPathArg ? decodeStringLiteral(rawPathArg) : undefined;
        const isDynamic = !literalPath;

        const methodsArg = extractKwarg(call.rawArgs, 'methods');
        const viewFuncArg = extractKwarg(call.rawArgs, 'view_func') ?? args[1]?.trim();

        // Check if view_func is MethodView.as_view(...)
        let cls: PythonClass | undefined;
        let fn: PythonFunction | undefined;
        let handlerName = viewFuncArg;

        if (viewFuncArg) {
          const asViewMatch = viewFuncArg.match(/([A-Za-z_]\w*)\.as_view\s*\(/);
          if (asViewMatch) {
            const clsName = asViewMatch[1]!;
            cls = rec.parsed.classes.get(clsName) ?? schemaRegistry.getClass(clsName);
            handlerName = clsName;
          } else {
            fn = rec.parsed.functions.get(viewFuncArg);
          }
        }

        let routeMethods: HttpMethod[] = ['GET'];
        if (methodsArg) {
          routeMethods = parseMethods(methodsArg);
        } else if (cls) {
          // Extract methods from MethodView definitions
          const definedMethods = cls.methods
            .map((m) => m.name.toUpperCase())
            .filter((m): m is HttpMethod => METHODS.has(m as HttpMethod));
          if (definedMethods.length) routeMethods = definedMethods;
        }

        candidates.push({
          receiver: call.receiver || 'app',
          path: literalPath ?? (rawPathArg || '/'),
          methods: routeMethods,
          line: call.line,
          fn,
          cls,
          handlerName,
          isDynamic,
          rawExpression: isDynamic ? rawPathArg : undefined,
          file: rec,
          decorators: [],
        });
      }

      // 4c. flask_restful api.add_resource(...) calls
      if (call.method === 'add_resource') {
        const args = splitArguments(call.rawArgs);
        const resClassName = args[0]?.trim();
        const rawPathArg = args[1]?.trim();
        const literalPath = rawPathArg ? decodeStringLiteral(rawPathArg) : undefined;
        const isDynamic = !literalPath;

        let routeMethods: HttpMethod[] = ['GET'];
        let cls: PythonClass | undefined;
        if (resClassName) {
          cls = rec.parsed.classes.get(resClassName) ?? schemaRegistry.getClass(resClassName);
          if (cls) {
            const definedMethods = cls.methods
              .map((m) => m.name.toUpperCase())
              .filter((m): m is HttpMethod => METHODS.has(m as HttpMethod));
            if (definedMethods.length) routeMethods = definedMethods;
          }
        }

        candidates.push({
          receiver: call.receiver || 'app',
          path: literalPath ?? (rawPathArg || '/'),
          methods: routeMethods,
          line: call.line,
          cls,
          handlerName: resClassName,
          isDynamic,
          rawExpression: isDynamic ? rawPathArg : undefined,
          file: rec,
          decorators: [],
        });
      }
    }
  }

  // 5. Build endpoints
  const endpoints: Endpoint[] = [];

  for (const cand of candidates) {
    if (cand.isDynamic) {
      diagnostics.push(
        createDiagnostic('MT-R003', { rawExpression: cand.rawExpression ?? cand.path }, { file: cand.file.display, line: cand.line })
      );
      continue;
    }

    if (cand.hasSubdomain) {
      diagnostics.push(
        createDiagnostic('MT-R003', { rawExpression: `subdomain on ${cand.path}` }, { file: cand.file.display, line: cand.line })
      );
    }

    const prefix = blueprintPrefixes.get(cand.receiver) ?? '';
    const fullPath = pathJoin(prefix, cand.path);

    // Class decorators attribute e.g. decorators = [login_required]
    let classDecorators: string[] = [];
    if (cand.cls) {
      const decAttr = cand.cls.attributes.get('decorators');
      if (decAttr) {
        classDecorators = decAttr
          .replace(/[[\]]/g, '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      }
    }

    const functionBody = cand.fn?.body ?? cand.cls?.raw ?? '';
    const routeAuth = resolveRouteAuth({
      routeLine: cand.line,
      decorators: cand.decorators,
      functionBody,
      filePath: cand.file.display,
      endpointName: cand.handlerName,
      routePath: fullPath,
      receiver: cand.receiver,
      classDecorators,
      hooks,
    });

    const effect = inferEffect(functionBody);

    for (const method of cand.methods) {
      // Find method-specific function inside MethodView / Resource if applicable
      const methodFn = cand.cls ? cand.cls.methods.find((m) => m.name.toUpperCase() === method) : cand.fn;

      const params = extractHandlerInputs({
        fn: methodFn,
        filePath: cand.file.display,
        line: cand.line,
        routePath: fullPath,
        schemaRegistry,
      });

      endpoints.push({
        id: generateEndpointId(method, fullPath),
        method,
        path: fullPath,
        auth: routeAuth,
        effect,
        params,
        responses: [],
        middleware: [],
        provenance: {
          kind: 'literal',
          filePath: cand.file.display,
          line: cand.line,
          column: 1,
        },
        confidence: 'confirmed',
      });
    }
  }

  return {
    modelVersion: '1.2.0',
    project: {
      name: path.basename(absolute),
      framework: 'flask',
      language: 'python',
      root: absolute,
    },
    endpoints: sortEndpoints(endpoints),
    diagnostics: diagnostics.sort((a, b) => (`${a.file}:${a.line}` < `${b.file}:${b.line}` ? -1 : 1)),
  };
}
