import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { scanKoa } from '../src/scanner.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixtureNames = (await readdir(fixtures)).sort();

describe('Koa fixture goldens', () => {
  for (const name of fixtureNames) {
    it(name, async () => {
      const root = path.join(fixtures, name);
      expect(await scanKoa(root)).toEqual(JSON.parse(await readFile(path.join(root, 'expected.json'), 'utf8')));
    });
  }
});
