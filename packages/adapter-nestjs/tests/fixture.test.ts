import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectNestjs, NestjsAdapter } from '../src/index.js';

const fixtures = [
  'routes', 'prefixes', 'inputs', 'auth', 'dependency-injection', 'effects', 'malformed',
  'method-get', 'method-post', 'method-put', 'method-patch', 'method-delete', 'method-head', 'method-options', 'method-all',
  'controller-root', 'controller-constant', 'route-constant', 'input-query', 'input-param', 'input-body', 'input-headers',
  'guard-custom', 'path-empty', 'dynamic-route', 'dynamic-controller', 'template-route', 'controller-no-path',
];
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
  it('exports the detector independently of the adapter', async () => {
    const fixture = path.resolve(__dirname, '../../../fixtures/nestjs/detection');
    await expect(detectNestjs(fixture)).resolves.toBe(true);
  });
  it('requires Nest core even when a platform package is present', async () => {
    const fixture = path.resolve(__dirname, '../../../fixtures/nestjs/detection-platform-without-core');
    await expect(detectNestjs(fixture)).resolves.toBe(false);
  });
});

it('expands literal controller and method path arrays', async () => {
  const fixture = path.resolve(__dirname, '../../../fixtures/nestjs/path-arrays');
  const model = await new NestjsAdapter().scan(fixture);
  expect(model.endpoints.map(endpoint => endpoint.path)).toEqual([
    '/accounts/active', '/accounts/recent', '/users/active', '/users/recent',
  ]);
});

it('includes controllers from reachable modules and reports unreachable controllers', async () => {
  const fixture = path.resolve(__dirname, '../../../fixtures/nestjs/module-reachability');
  const model = await new NestjsAdapter().scan(fixture);
  expect(model.endpoints.map(endpoint => endpoint.path)).toEqual(['/included']);
  expect(model.diagnostics.some(diagnostic => diagnostic.message.includes('ExcludedController'))).toBe(true);
});
