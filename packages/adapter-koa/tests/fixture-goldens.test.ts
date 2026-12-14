import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { detectKoa } from '../src/adapter.js';
import { scanKoa } from '../src/scanner.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixtureNames = (await readdir(fixtures)).sort();
const normalize = (value: unknown) => JSON.parse(JSON.stringify(value).replaceAll('packages/adapter-koa/', ''));

describe('Koa fixture goldens', () => {
  for (const name of fixtureNames) {
    it(name, async () => {
      const root = path.join(fixtures, name);
      expect(normalize(await scanKoa(root))).toEqual(JSON.parse(await readFile(path.join(root, 'expected.json'), 'utf8')));
    });
  }
});

describe('Koa detection', () => {
  it('requires Koa and a companion package', async () => {
    expect(await detectKoa(path.join(fixtures, 'detection'))).toBe(true);
    expect(await detectKoa(path.join(fixtures, 'routes'))).toBe(false);
  });
});
