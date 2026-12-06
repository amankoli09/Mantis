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
  type Endpoint,
  type HttpMethod,
} from '@mantis/core';
import { parseGoFile } from './go-parser.js';
import { extractHandlerInputs } from './inputs.js';
import { extractHandlerEffect } from './effects.js';
import {
  createNoAuth,
  extractMiddlewareFromWrapper,
  resolveMiddlewareChain,
  type AuthDetectionResult,
} from './auth.js';
import type { GoFile, GoFunc } from './types.js';

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'];
const SKIP = new Set(['vendor', '.git', 'node_modules', 'dist', 'build', 'coverage', '.worktrees']);

async function findGoFiles(root: string, relative = ''): Promise<string[]> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    const next = path.join(relative, entry.name);
    if (entry.isDirectory() && !SKIP.has(entry.name)) {
      files.push(...(await findGoFiles(root, next)));
    } else if (entry.isFile() && entry.name.endsWith('.go') && !entry.name.endsWith('_test.go')) {
      files.push(next);
    }
  }
  return files.sort();
}

function joinPath(prefix: string, local: string): string {
  if (!prefix) return local.startsWith('/') || local.includes('.') ? local : `/${local}`;
  const cleanPrefix = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
  const cleanLocal = local.startsWith('/') ? local.slice(1) : local;
  return `${cleanPrefix}/${cleanLocal}`.replace(/\/+/g, '/');
}

function resolveHandler(
  handlerExpr: string,
  _file: GoFile,
  allFiles: GoFile[],
): { fn?: GoFunc; rawHandler: string } {
  const clean = handlerExpr.trim();
  // Strip http.HandlerFunc(...) wrapper
  const unwrapped = clean.match(/^(?:http\.)?HandlerFunc\((.*)\)$/)?.[1]?.trim() ?? clean;

  // Check if it is a struct method: s.handleUsers
  const dot = unwrapped.lastIndexOf('.');
  if (dot >= 0) {
    const methodName = unwrapped.slice(dot + 1);
    for (const f of allFiles) {
      if (f.functions.has(methodName)) return { fn: f.functions.get(methodName), rawHandler: clean };
      for (const m of f.methods.values()) {
        if (m.name === methodName) return { fn: m, rawHandler: clean };
      }
    }
  }

  // Check named function
  for (const f of allFiles) {
    if (f.functions.has(unwrapped)) return { fn: f.functions.get(unwrapped), rawHandler: clean };
  }

  return { rawHandler: clean };
}

interface ParsedNetHttpPattern {
  path: string;
  methods: HttpMethod[];
  uncertain: boolean;
  isHost: boolean;
  isSubtree: boolean;
}

function parseNetHttpPattern(
  raw: string,
  handlerFn?: GoFunc,
): ParsedNetHttpPattern {
  const explicit = raw.match(/^(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\s+(.+)$/);
  if (explicit) {
    const method = explicit[1] as HttpMethod;
    const path = explicit[2]!;
    return {
      path,
      methods: [method],
      uncertain: path.endsWith('/'),
      isHost: !path.startsWith('/') && path.includes('/'),
      isSubtree: path.endsWith('/'),
    };
  }

  const isHost = !raw.startsWith('/') && raw.includes('/');
  const isSubtree = raw.endsWith('/');

  if (handlerFn && handlerFn.checkedMethods.length > 0) {
    return {
      path: raw,
      methods: handlerFn.checkedMethods,
      uncertain: isHost || isSubtree,
      isHost,
      isSubtree,
    };
  }

  return {
    path: raw,
    methods: METHODS,
    uncertain: true,
    isHost,
    isSubtree,
  };
}

export async function scanGo(root: string): Promise<ApiModel> {
  const absolute = path.resolve(root);
  const diagnostics: Diagnostic[] = [];
  const files: GoFile[] = [];

  // 1. Discover and parse all Go source files
  const relativeFiles = await findGoFiles(absolute);
  for (const rel of relativeFiles) {
    const fullPath = path.join(absolute, rel);
    const displayPath = rel.split(path.sep).join('/');
    let source: string;
    try {
      source = await readBoundedFile(fullPath, 'source', CONFIG_FILE_BYTES);
    } catch (error) {
      diagnostics.push(
        createDiagnostic('MT-P001', {
          file: displayPath,
          reason: error instanceof Error ? error.message : String(error),
        }),
      );
      continue;
    }

    const goFile = await parseGoFile(fullPath, displayPath, source);
    files.push(goFile);

    // Emit parse diagnostics if any syntax errors occurred
    for (const err of goFile.errors) {
      diagnostics.push(
        createDiagnostic(
          'MT-P001',
          { file: displayPath, reason: err.reason },
          { file: displayPath, line: err.line, column: err.column },
        ),
      );
    }
  }

  // Check for unsupported routers: Fiber and gorilla/mux
  for (const f of files) {
    for (const imp of f.imports.values()) {
      if (imp.includes('github.com/gofiber/fiber')) {
        diagnostics.push(
          createDiagnostic('MT-R005', {
            feature: 'Fiber router is not supported yet',
          }),
        );
      } else if (imp.includes('github.com/gorilla/mux')) {
        diagnostics.push(
          createDiagnostic('MT-R005', {
            feature: 'gorilla/mux router is not supported yet',
          }),
        );
      }
    }
  }

  const endpoints: Endpoint[] = [];

  // ==========================================
  // Router 1: net/http
  // ==========================================
  const netHttpMounts = new Map<string, string>();
  for (const f of files) {
    for (const call of f.calls) {
      if (
        call.method === 'Handle' &&
        call.args.length >= 2 &&
        call.argTexts[1]?.startsWith('http.StripPrefix')
      ) {
        const mountPath = call.argTexts[0] ?? '';
        const targetVar = call.argTexts[1].match(/http\.StripPrefix\([^,]+,\s*(\w+)\)/)?.[1];
        if (targetVar) {
          netHttpMounts.set(targetVar, mountPath.replace(/\/$/, ''));
        }
      }
    }
  }

  for (const f of files) {
    for (const call of f.calls) {
      if (call.method !== 'HandleFunc' && call.method !== 'Handle') continue;
      // Skip StripPrefix mounts
      if (call.argTexts[1]?.startsWith('http.StripPrefix')) continue;

      const pathArgNode = call.args[0];
      if (!pathArgNode) continue;

      // Check if path is dynamic variable or expression
      const rawPath = call.argTexts[0];
      const isLiteral =
        pathArgNode.type === 'interpreted_string_literal' ||
        pathArgNode.type === 'raw_string_literal';

      if (!isLiteral) {
        // Dynamic path expression
        diagnostics.push(
          createDiagnostic(
            'MT-R003',
            { rawExpression: pathArgNode.text },
            { file: f.displayPath, line: call.line, column: call.column },
          ),
        );
        continue;
      }

      const rawHandler = call.argTexts[1] ?? '';
      const { fn: handlerFn } = resolveHandler(rawHandler, f, files);
      const patternInfo = parseNetHttpPattern(rawPath ?? '', handlerFn);

      let finalPath = patternInfo.path;
      const prefix = call.receiver ? netHttpMounts.get(call.receiver) : undefined;
      if (prefix) {
        finalPath = joinPath(prefix, finalPath);
      }

      // Auth & Middleware extraction
      let authInfo: AuthDetectionResult = {
        auth: createNoAuth(),
        middleware: [],
      };

      if (rawHandler) {
        authInfo = extractMiddlewareFromWrapper(rawHandler, f.displayPath, call.line, files);
      }

      // Input extraction
      const params = extractHandlerInputs(handlerFn, finalPath, f.displayPath, call.line, files);

      // Effect extraction
      const effectInfo = extractHandlerEffect(handlerFn, f.displayPath, call.line);

      const rawSnippet = prefix
        ? (rawPath?.startsWith(patternInfo.methods[0] + ' ') ? `${patternInfo.methods[0]} ${finalPath}` : finalPath)
        : rawPath;

      for (const method of patternInfo.methods) {
        const ep: Endpoint = {
          id: generateEndpointId(method, finalPath),
          method,
          path: finalPath,
          auth: authInfo.auth,
          effect: effectInfo.effect,
          ...(effectInfo.effectEvidence ? { effectEvidence: effectInfo.effectEvidence } : {}),
          params,
          middleware: authInfo.middleware,
          responses: [],
          provenance: {
            kind: 'literal',
            filePath: f.displayPath,
            line: call.line,
            column: 0,
            snippet: rawSnippet,
          },
          confidence: patternInfo.uncertain ? 'uncertain' : 'confirmed',
          ...(patternInfo.uncertain ? { confidenceReason: 'MT-R005' as const } : {}),
        };
        endpoints.push(ep);
      }
    }
  }

  // ==========================================
  // Router 2: Gin
  // ==========================================
  const ginPrefixes = new Map<string, string>();
  const ginMiddleware = new Map<string, string[]>();

  // Collect router and group instances
  for (const f of files) {
    for (const assign of f.assignments) {
      if (assign.callReceiver === 'gin' && (assign.callMethod === 'Default' || assign.callMethod === 'New')) {
        ginPrefixes.set(assign.name, '');
        ginMiddleware.set(assign.name, []);
      } else if (assign.callMethod === 'Group' && assign.callReceiver && ginPrefixes.has(assign.callReceiver)) {
        const parentPrefix = ginPrefixes.get(assign.callReceiver)!;
        const localPrefix = assign.callArgs?.[0] ?? '';
        const fullPrefix = joinPath(parentPrefix, localPrefix);
        ginPrefixes.set(assign.name, fullPrefix);

        const parentMw = ginMiddleware.get(assign.callReceiver) ?? [];
        const localMw = assign.callArgs?.slice(1) ?? [];
        ginMiddleware.set(assign.name, [...parentMw, ...localMw]);
      }
    }
  }

  const GIN_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD', 'Any']);

  for (const f of files) {
    for (const call of f.calls) {
      if (!call.receiver || !ginPrefixes.has(call.receiver)) continue;

      if (call.method === 'Use') {
        const existing = ginMiddleware.get(call.receiver) ?? [];
        ginMiddleware.set(call.receiver, [...existing, ...call.argTexts]);
        continue;
      }

      if (!GIN_METHODS.has(call.method)) continue;

      const pathArgNode = call.args[0];
      if (!pathArgNode) continue;

      const isLiteral =
        pathArgNode.type === 'interpreted_string_literal' ||
        pathArgNode.type === 'raw_string_literal';

      if (!isLiteral) {
        diagnostics.push(
          createDiagnostic(
            'MT-R003',
            { rawExpression: pathArgNode.text },
            { file: f.displayPath, line: call.line, column: call.column },
          ),
        );
        continue;
      }

      const localPath = call.argTexts[0] ?? '';
      const prefix = ginPrefixes.get(call.receiver)!;
      const fullPath = joinPath(prefix, localPath);

      const routeMw = call.argTexts.slice(1, -1);
      const handlerExpr = call.argTexts[call.argTexts.length - 1] ?? '';
      const { fn: handlerFn } = resolveHandler(handlerExpr, f, files);

      const allMw = [...(ginMiddleware.get(call.receiver) ?? []), ...routeMw];
      const authInfo = resolveMiddlewareChain(allMw, f.displayPath, call.line, files);
      const params = extractHandlerInputs(handlerFn, fullPath, f.displayPath, call.line, files);
      const effectInfo = extractHandlerEffect(handlerFn, f.displayPath, call.line);

      const methods: HttpMethod[] = call.method === 'Any' ? METHODS : [call.method as HttpMethod];

      for (const method of methods) {
        endpoints.push({
          id: generateEndpointId(method, fullPath),
          method,
          path: fullPath,
          auth: authInfo.auth,
          effect: effectInfo.effect,
          ...(effectInfo.effectEvidence ? { effectEvidence: effectInfo.effectEvidence } : {}),
          params,
          middleware: authInfo.middleware,
          responses: [],
          provenance: {
            kind: 'literal',
            filePath: f.displayPath,
            line: call.line,
            column: 0,
            snippet: `${method} ${fullPath}`,
          },
          confidence: 'confirmed',
        });
      }
    }
  }

  // ==========================================
  // Router 3: chi
  // ==========================================
  const chiPrefixes = new Map<string, string>();
  for (const f of files) {
    for (const assign of f.assignments) {
      if (assign.callReceiver === 'chi' && assign.callMethod === 'NewRouter') {
        chiPrefixes.set(assign.name, '');
      }
    }
    for (const call of f.calls) {
      if (call.method === 'Route' && call.receiver && call.args.length >= 2) {
        const localPrefix = call.argTexts[0] ?? '';
        const currentPrefix = chiPrefixes.get(call.receiver) ?? '';
        const fullPrefix = joinPath(currentPrefix, localPrefix);
        chiPrefixes.set(call.receiver, fullPrefix);
      } else if (call.method === 'Mount' && call.receiver && call.args.length >= 2) {
        const localPrefix = call.argTexts[0] ?? '';
        const subRouter = call.argTexts[1];
        if (subRouter) {
          const currentPrefix = chiPrefixes.get(call.receiver) ?? '';
          chiPrefixes.set(subRouter, joinPath(currentPrefix, localPrefix));
        }
      }
    }
  }

  const CHI_METHODS: Record<string, HttpMethod> = {
    Get: 'GET',
    Post: 'POST',
    Put: 'PUT',
    Patch: 'PATCH',
    Delete: 'DELETE',
    Options: 'OPTIONS',
    Head: 'HEAD',
    Connect: 'CONNECT' as HttpMethod,
    Trace: 'TRACE' as HttpMethod,
  };

  for (const f of files) {
    for (const call of f.calls) {
      if (!call.receiver || !CHI_METHODS[call.method]) continue;

      let rootRouter = call.receiver;
      const chainedMw: string[] = [];
      let parent = call.chainParent;
      while (parent) {
        if (parent.method === 'With') {
          chainedMw.push(...parent.argTexts);
        }
        if (parent.receiver) rootRouter = parent.receiver;
        parent = parent.chainParent;
      }

      if (!chiPrefixes.has(rootRouter)) continue;

      const pathArgNode = call.args[0];
      if (!pathArgNode) continue;

      const isLiteral =
        pathArgNode.type === 'interpreted_string_literal' ||
        pathArgNode.type === 'raw_string_literal';

      if (!isLiteral) {
        diagnostics.push(
          createDiagnostic(
            'MT-R003',
            { rawExpression: pathArgNode.text },
            { file: f.displayPath, line: call.line, column: call.column },
          ),
        );
        continue;
      }

      const localPath = call.argTexts[0] ?? '';
      const prefix = chiPrefixes.get(rootRouter)!;
      const fullPath = joinPath(prefix, localPath);

      const handlerExpr = call.argTexts[1] ?? '';
      const { fn: handlerFn } = resolveHandler(handlerExpr, f, files);

      const authInfo = resolveMiddlewareChain(chainedMw, f.displayPath, call.line, files);
      const params = extractHandlerInputs(handlerFn, fullPath, f.displayPath, call.line, files);
      const effectInfo = extractHandlerEffect(handlerFn, f.displayPath, call.line);

      const method = CHI_METHODS[call.method]!;

      endpoints.push({
        id: generateEndpointId(method, fullPath),
        method,
        path: fullPath,
        auth: authInfo.auth,
        effect: effectInfo.effect,
        ...(effectInfo.effectEvidence ? { effectEvidence: effectInfo.effectEvidence } : {}),
        params,
        middleware: authInfo.middleware,
        responses: [],
        provenance: {
          kind: 'literal',
          filePath: f.displayPath,
          line: call.line,
          column: 0,
          snippet: `${method} ${fullPath}`,
        },
        confidence: 'confirmed',
      });
    }
  }

  // ==========================================
  // Router 4: Echo
  // ==========================================
  const echoPrefixes = new Map<string, string>();
  const echoMiddleware = new Map<string, string[]>();

  for (const f of files) {
    for (const assign of f.assignments) {
      if (assign.callReceiver === 'echo' && assign.callMethod === 'New') {
        echoPrefixes.set(assign.name, '');
        echoMiddleware.set(assign.name, []);
      } else if (assign.callMethod === 'Group' && assign.callReceiver && echoPrefixes.has(assign.callReceiver)) {
        const parentPrefix = echoPrefixes.get(assign.callReceiver)!;
        const localPrefix = assign.callArgs?.[0] ?? '';
        const fullPrefix = joinPath(parentPrefix, localPrefix);
        echoPrefixes.set(assign.name, fullPrefix);

        const parentMw = echoMiddleware.get(assign.callReceiver) ?? [];
        const localMw = assign.callArgs?.slice(1) ?? [];
        echoMiddleware.set(assign.name, [...parentMw, ...localMw]);
      }
    }
  }

  const ECHO_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD', 'Any']);

  for (const f of files) {
    for (const call of f.calls) {
      if (!call.receiver || !echoPrefixes.has(call.receiver)) continue;

      if (call.method === 'Use' || call.method === 'Pre') {
        const existing = echoMiddleware.get(call.receiver) ?? [];
        echoMiddleware.set(call.receiver, [...existing, ...call.argTexts]);
        continue;
      }

      if (!ECHO_METHODS.has(call.method)) continue;

      const pathArgNode = call.args[0];
      if (!pathArgNode) continue;

      const isLiteral =
        pathArgNode.type === 'interpreted_string_literal' ||
        pathArgNode.type === 'raw_string_literal';

      if (!isLiteral) {
        diagnostics.push(
          createDiagnostic(
            'MT-R003',
            { rawExpression: pathArgNode.text },
            { file: f.displayPath, line: call.line, column: call.column },
          ),
        );
        continue;
      }

      const localPath = call.argTexts[0] ?? '';
      const prefix = echoPrefixes.get(call.receiver)!;
      const fullPath = joinPath(prefix, localPath);

      const routeMw = call.argTexts.slice(1, -1);
      const handlerExpr = call.argTexts[call.argTexts.length - 1] ?? '';
      const { fn: handlerFn } = resolveHandler(handlerExpr, f, files);

      const allMw = [...(echoMiddleware.get(call.receiver) ?? []), ...routeMw];
      const authInfo = resolveMiddlewareChain(allMw, f.displayPath, call.line, files);
      const params = extractHandlerInputs(handlerFn, fullPath, f.displayPath, call.line, files);
      const effectInfo = extractHandlerEffect(handlerFn, f.displayPath, call.line);

      const methods: HttpMethod[] = call.method === 'Any' ? METHODS : [call.method as HttpMethod];

      for (const method of methods) {
        endpoints.push({
          id: generateEndpointId(method, fullPath),
          method,
          path: fullPath,
          auth: authInfo.auth,
          effect: effectInfo.effect,
          ...(effectInfo.effectEvidence ? { effectEvidence: effectInfo.effectEvidence } : {}),
          params,
          middleware: authInfo.middleware,
          responses: [],
          provenance: {
            kind: 'literal',
            filePath: f.displayPath,
            line: call.line,
            column: 0,
            snippet: `${method} ${fullPath}`,
          },
          confidence: 'confirmed',
        });
      }
    }
  }

  // Deduplicate endpoints by ID
  const unique = new Map<string, Endpoint>();
  for (const ep of endpoints) {
    unique.set(ep.id, ep);
  }

  // Deterministic sorting of endpoints and diagnostics
  const sortedEndpoints = sortEndpoints([...unique.values()]);
  const sortedDiagnostics = diagnostics.sort((a, b) =>
    (a.file ?? '').localeCompare(b.file ?? '') ||
    (a.line ?? 0) - (b.line ?? 0) ||
    a.code.localeCompare(b.code),
  );

  return {
    modelVersion: '1.2.0',
    project: {
      framework: 'go',
      language: 'go',
      root: absolute,
    },
    endpoints: sortedEndpoints,
    diagnostics: sortedDiagnostics,
  };
}
