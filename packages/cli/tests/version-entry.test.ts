import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import manifest from '../package.json' with { type: 'json' };

describe('packaged executable version path', () => {
  it('prints the version without loading the CLI or any engine', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mantis-version-'));
    try {
      const loader = path.join(dir, 'loader.mjs');
      writeFileSync(loader, `export async function load(url, context, nextLoad) {
        const result = await nextLoad(url, context);
        if (url.includes('/packages/cli/dist/') && !url.endsWith('/bin.js') && !String(result.source).startsWith('// package.json')) throw new Error('UNEXPECTED_CLI_MODULE: ' + url);
        return result;
      }`);
      const bin = path.resolve(__dirname, '../dist/bin.js');
      for (const flag of ['--version', '-V']) {
        const result = spawnSync(process.execPath, ['--experimental-loader', pathToFileURL(loader).href, bin, flag], {
          encoding: 'utf8', timeout: 5000,
        });
        expect(result.status, result.stderr).toBe(0);
        expect(result.stdout.trim()).toBe(manifest.version);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
