import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { scanKoa } from '../src/scanner.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

describe('Koa fixture goldens', () => {
  it('routes', async () => {
    const root = path.join(fixtures, 'routes');
    expect(await scanKoa(root)).toEqual(JSON.parse(await readFile(path.join(root, 'expected.json'), 'utf8')));
  });
});
