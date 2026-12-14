import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DjangoAdapter } from '../src/index.js';

describe('Django fixture goldens', () => {
  for (const name of ['routes', 'views', 'prefixes', 'inputs', 'auth', 'effects', 'malformed']) it(`matches the scanner-generated and source-reviewed ${name} golden`, async () => {
    const fixture = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/django', name);
    const normalize = (model: Awaited<ReturnType<DjangoAdapter['scan']>>) => ({ ...model, project: { ...model.project!, root: '<fixture>' } });
    const actual = normalize(await new DjangoAdapter().scan(fixture));
    const golden = path.join(fixture, 'expected.json');
    if (process.env.UPDATE_GOLDENS === '1') await writeFile(golden, `${JSON.stringify(actual, null, 2)}\n`);
    expect(actual).toEqual(normalize(JSON.parse(await readFile(golden, 'utf8'))));
  });
});
