import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NestjsAdapter } from '../src/index.js';

const fixtures = ['routes', 'prefixes', 'inputs', 'auth', 'dependency-injection', 'effects', 'malformed'];
describe.each(fixtures)('NestJS fixture %s', name => it('matches its scanner-generated strict golden', async () => {
  const fixture = path.resolve(__dirname, '../../../fixtures/nestjs', name);
  const model = await new NestjsAdapter().scan(fixture);
  const root = path.relative(process.cwd(), fixture).split(path.sep).join('/') || '.';
  const normalized = JSON.parse(JSON.stringify(model).split(root).join('<fixture>'));
  expect(normalized).toStrictEqual(JSON.parse(await readFile(path.join(fixture, 'expected.json'), 'utf8')));
}));

describe('NestJS detection', () => {
  for (const name of ['detection', 'detection-missing-platform']) it(`${name} matches its generated golden`, async () => {
    const fixture = path.resolve(__dirname, '../../../fixtures/nestjs', name);
    expect({ detected: await new NestjsAdapter().detect(fixture) }).toStrictEqual(JSON.parse(await readFile(path.join(fixture, 'expected.json'), 'utf8')));
  });
});
