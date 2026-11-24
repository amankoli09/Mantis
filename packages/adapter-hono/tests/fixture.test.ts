import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HonoAdapter } from '../src/index.js';
const fixtures = ['simple', 'factory-cross-file', 'prefix-provenance', 'request-inputs', 'validators', 'typed-json', 'auth-scope', 'auth-providers', 'auth-exemptions', 'effects'];
describe.each(fixtures)('Hono fixture %s', (name) => it('matches its strict golden', async () => {
  const fixture = path.resolve(__dirname, '../../../fixtures/hono', name);
  const model = await new HonoAdapter().scan(fixture);
  const root = path.relative(process.cwd(), fixture).split(path.sep).join('/') || '.';
  const normalized = JSON.parse(JSON.stringify(model).split(root).join('<fixture>'));
  expect(normalized).toStrictEqual(JSON.parse(await readFile(path.join(fixture, 'expected.json'), 'utf8')));
}));
