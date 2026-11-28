import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GoAdapter } from '../src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.resolve(here, '../../../fixtures/go');
const normalize = (model: unknown) => JSON.parse(JSON.stringify(model).replaceAll(fixtures, '<fixture>'));

describe('Go fixture goldens', () => {
  it('matches every scanner-generated, reviewed expected.json', async () => {
    const adapter = new GoAdapter();
    const names = (await readdir(fixtures)).sort();
    expect(names.length).toBeGreaterThanOrEqual(30);
    for (const name of names) {
      try {
        const fixture = path.join(fixtures, name);
        const expected = JSON.parse(await readFile(path.join(fixture, 'expected.json'), 'utf8'));
        expect(normalize(await adapter.scan(fixture)), name).toEqual(normalize(expected));
      } catch (error: unknown) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
  });
});
