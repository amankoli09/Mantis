import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DjangoAdapter } from '../src/index.js';

const fixture = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/django/routes');
describe('Django fixture goldens', () => {
  it('matches the scanner-generated and source-reviewed routes golden', async () => {
    const normalize = (model: Awaited<ReturnType<DjangoAdapter['scan']>>) => ({ ...model, project: { ...model.project!, root: '<fixture>' } });
    expect(normalize(await new DjangoAdapter().scan(fixture))).toEqual(normalize(JSON.parse(await readFile(path.join(fixture, 'expected.json'), 'utf8'))));
  });
});
