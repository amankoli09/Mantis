import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FastApiAdapter } from '../src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesRoot = path.resolve(__dirname, '../../../fixtures/fastapi');
const normalize = (value: unknown) => JSON.parse(JSON.stringify(value).replace(/(?:\.\.\/)*fixtures\/fastapi/g, '<fixture>'));

describe('FastAPI fixture goldens', () => {
  it('matches every scanner-generated expected.json', async () => {
    const adapter = new FastApiAdapter();
    const fixtures = (await readdir(fixturesRoot)).sort();
    expect(fixtures.length).toBeGreaterThanOrEqual(30);
    for (const fixture of fixtures) {
      const expected = JSON.parse(await readFile(path.join(fixturesRoot, fixture, 'expected.json'), 'utf8'));
      expect(normalize(await adapter.scan(path.join(fixturesRoot, fixture))), fixture).toEqual(normalize(expected));
    }
  });
});
