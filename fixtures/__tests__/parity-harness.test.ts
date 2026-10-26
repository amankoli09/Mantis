import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanProject } from '../../packages/adapter-express/src/scanner.js';
import type { ApiModel, Endpoint } from '../../packages/core/src/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

/**
 * Short, explicit allow-list of justified structural differences between JS and TS scans.
 * Under 10 entries, each with a justification comment.
 */
export const PARITY_ALLOW_LIST = [
  {
    field: 'project.language',
    reason: 'TypeScript projects are detected with language: "typescript" instead of "javascript".',
  },
  {
    field: 'project.root',
    reason: 'Fixture roots live in separate directories (e.g. fixtures/simple vs fixtures/ts-simple).',
  },
  {
    field: 'metadata.rootDir',
    reason: 'Absolute directory paths differ between JS and TS fixture directories.',
  },
  {
    field: 'metadata.scannedAt',
    reason: 'Dynamic timestamp of scanning time differs between scanner invocations.',
  },
  {
    field: 'provenance.filePath',
    reason: 'Source code files use .ts/.mts extensions instead of .js/.mjs extensions.',
  },
  {
    field: 'provenance.line_column_and_snippet',
    reason: 'Line/column coordinates and code snippets may differ due to TypeScript import types and type annotations.',
  },
  {
    field: 'mountChain[].filePath_and_line',
    reason: 'Router mount chain file paths point to .ts instead of .js files, with TS line numbers.',
  },
  {
    field: 'diagnostics[].file_and_lines',
    reason: 'Diagnostic file locations point to .ts files and corresponding TS line numbers.',
  },
] as const;

function normalizeFilePath(filePath?: string): string {
  if (!filePath) return '';
  const clean = filePath.replace(/^fixtures\/[^/]+\/app\//, '');
  return clean.replace(/\.ts$/, '.js').replace(/\.mts$/, '.mjs').replace(/\.cts$/, '.cjs');
}

function normalizeProvenance(prov?: any): any {
  if (!prov) return undefined;
  return {
    ...prov,
    filePath: normalizeFilePath(prov.filePath),
    line: 0,
    column: 0,
    snippet: undefined,
  };
}

/**
 * Normalizes an ApiModel for JS/TS parity comparison according to the allow-list.
 */
export function normalizeForParity(model: ApiModel): Record<string, unknown> {
  const clone = JSON.parse(JSON.stringify(model)) as ApiModel;

  if (clone.project) {
    clone.project.language = '[LANGUAGE]';
    clone.project.root = '[ROOT]';
  }

  if (clone.metadata) {
    clone.metadata.rootDir = '[ROOT]';
    clone.metadata.scannedAt = '[SCANNED_AT]';
  }

  clone.endpoints = (clone.endpoints || []).map((ep: Endpoint) => {
    const epClone: any = {
      ...ep,
      provenance: normalizeProvenance(ep.provenance),
      mountChain: (ep.mountChain || []).map((mc) => ({
        ...mc,
        filePath: normalizeFilePath(mc.filePath),
        line: 0,
      })),
    };

    if (epClone.auth?.evidence) {
      epClone.auth.evidence = {
        ...epClone.auth.evidence,
        filePath: normalizeFilePath(epClone.auth.evidence.filePath),
        line: 0,
      };
    }

    if (epClone.effectEvidence) {
      epClone.effectEvidence = {
        ...epClone.effectEvidence,
        filePath: normalizeFilePath(epClone.effectEvidence.filePath),
        line: 0,
      };
    }

    if (epClone.params) {
      epClone.params = epClone.params.map((p: any) => ({
        ...p,
        provenance: normalizeProvenance(p.provenance),
      }));
    }

    if (epClone.requestBody?.provenance) {
      epClone.requestBody.provenance = normalizeProvenance(epClone.requestBody.provenance);
    }

    if (epClone.middleware) {
      epClone.middleware = epClone.middleware.map((m: any) => {
        if (typeof m === 'object' && m !== null) {
          return {
            ...m,
            provenance: normalizeProvenance(m.provenance),
          };
        }
        return m;
      });
    }

    return epClone;
  });

  // Sort endpoints deterministically by id
  clone.endpoints.sort((a, b) => a.id.localeCompare(b.id));

  clone.diagnostics = (clone.diagnostics || []).map((d) => ({
    ...d,
    file: d.file ? normalizeFilePath(d.file) : undefined,
    message: d.message ? d.message.replace(/\.ts\b/g, '.js') : d.message,
    line: 0,
    column: 0,
  }));

  // Sort diagnostics deterministically by code and message
  clone.diagnostics.sort((a, b) => `${a.code}:${a.message}`.localeCompare(`${b.code}:${b.message}`));

  return clone as unknown as Record<string, unknown>;
}

export const TWIN_PAIRS: Array<{ name: string; jsPath: string; tsPath: string }> = [
  {
    name: 'simple',
    jsPath: 'fixtures/simple/app',
    tsPath: 'fixtures/ts-simple/app',
  },
  {
    name: 'nested-routers',
    jsPath: 'fixtures/nested-routers/app',
    tsPath: 'fixtures/ts-nested-routers/app',
  },
  {
    name: 'auth-middleware',
    jsPath: 'fixtures/auth-middleware/app',
    tsPath: 'fixtures/ts-auth-middleware/app',
  },
  {
    name: 'router-cross-file',
    jsPath: 'fixtures/router-cross-file/app',
    tsPath: 'fixtures/ts-router-cross-file/app',
  },
  {
    name: 'router-root-mount',
    jsPath: 'fixtures/router-root-mount/app',
    tsPath: 'fixtures/ts-router-root-mount/app',
  },
  {
    name: 'router-single-file',
    jsPath: 'fixtures/router-single-file/app',
    tsPath: 'fixtures/ts-router-single-file/app',
  },
  {
    name: 'route-all',
    jsPath: 'fixtures/route-all/app',
    tsPath: 'fixtures/ts-route-all/app',
  },
  {
    name: 'inference-basic',
    jsPath: 'fixtures/inference-basic/app',
    tsPath: 'fixtures/ts-inference-basic/app',
  },
];

describe('M4-03: TypeScript Fixture Twins & Parity Harness', () => {
  it('allow-list is under 10 justified entries', () => {
    expect(PARITY_ALLOW_LIST.length).toBeLessThan(10);
    for (const item of PARITY_ALLOW_LIST) {
      expect(item.field).toBeDefined();
      expect(item.reason.length).toBeGreaterThan(10);
    }
  });

  it('contains at least 8 twin pairs', () => {
    expect(TWIN_PAIRS.length).toBeGreaterThanOrEqual(8);
  });

  for (const pair of TWIN_PAIRS) {
    it(`twin parity: ${pair.name} (JS vs TS)`, async () => {
      const jsModel = await scanProject(path.resolve(REPO_ROOT, pair.jsPath));
      const tsModel = await scanProject(path.resolve(REPO_ROOT, pair.tsPath));

      const normalizedJs = normalizeForParity(jsModel);
      const normalizedTs = normalizeForParity(tsModel);

      expect(normalizedTs).toStrictEqual(normalizedJs);
    });
  }

  it('deliberately broken twin makes the harness fail', async () => {
    const validJs = await scanProject(path.resolve(REPO_ROOT, 'fixtures/simple/app'));
    const brokenTs = await scanProject(path.resolve(REPO_ROOT, 'fixtures/simple/app'));

    // Inject a deliberate discrepancy into brokenTs
    (brokenTs.endpoints as any).push({
      id: 'DELETE /deliberate-missing-route',
      method: 'DELETE',
      path: '/deliberate-missing-route',
      provenance: {
        kind: 'literal',
        filePath: 'app.js',
        line: 1,
      },
    });

    const normJs = normalizeForParity(validJs);
    const normBroken = normalizeForParity(brokenTs);

    expect(() => {
      expect(normBroken).toStrictEqual(normJs);
    }).toThrow();
  });
});
