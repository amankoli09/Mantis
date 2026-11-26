import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NextjsAdapter } from '../src/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/nextjs/app-router-basic/app');
const pagesRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/nextjs/pages-router/app');
const inputsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/nextjs/inputs/app');
const authRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/nextjs/auth/app');
const effectsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/nextjs/effects/app');
const detectionRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/nextjs/detection');
const exportsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/nextjs/app-router-exports');
const paramsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/nextjs/params/app');
const handlerMapRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/nextjs/pages-handler-map/app');
const handlerScopeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/nextjs/handler-scope');

it('keeps authentication, inputs and effects within their own handler', async () => {
  const endpoints = (await new NextjsAdapter().scan(handlerScopeRoot)).endpoints;
  const get = endpoints.find(endpoint => endpoint.method === 'GET')!;
  const post = endpoints.find(endpoint => endpoint.method === 'POST')!;
  expect(get.auth.type).toBe('none');
  expect(get.effect).toBe('unknown');
  expect(get.requestBody).toBeUndefined();
  expect(post.auth.evidence?.signal).toBe('getServerSession');
  expect(post.effect).toBe('write');
  expect(post.requestBody).toBeDefined();
});

it('detects Next only when its dependency and a recognised routing root are present', async () => {
  const adapter = new NextjsAdapter();
  await expect(adapter.detect(path.join(detectionRoot, 'valid'))).resolves.toBe(true);
  await expect(adapter.detect(path.join(detectionRoot, 'no-next'))).resolves.toBe(false);
  await expect(adapter.detect(path.join(detectionRoot, 'no-root'))).resolves.toBe(false);
});

it('recognises named handler re-exports and preserves evidence from their source', async () => {
  const endpoints = (await new NextjsAdapter().scan(exportsRoot)).endpoints;
  expect(endpoints.map(endpoint => endpoint.method)).toEqual(['GET', 'POST']);
  expect(endpoints[0]?.requestBody).toBeDefined();
  expect(endpoints[1]?.auth.details).toContain('withAuth');
});

it('records dynamic route params when the handler receives promised params', async () => {
  const endpoint = (await new NextjsAdapter().scan(paramsRoot)).endpoints[0]!;
  expect(endpoint.params).toContainEqual(expect.objectContaining({ name: 'id', in: 'path' }));
});

it('recognises Pages API handler maps and records disabled body parsing', async () => {
  const endpoints = (await new NextjsAdapter().scan(handlerMapRoot)).endpoints;
  expect(endpoints.map(endpoint => endpoint.method)).toEqual(['GET', 'POST']);
  expect(endpoints.every(endpoint => endpoint.description === 'Next.js API bodyParser disabled')).toBe(true);
});

describe('Next.js App Router', () => {
  it('discovers route handlers and filesystem dynamic segments deterministically', async () => {
    const adapter = new NextjsAdapter();
    const model = await adapter.scan(root);
    expect(await adapter.scan(root)).toEqual(model);
    expect(model.endpoints.map(endpoint => [endpoint.method, endpoint.path])).toEqual([
      ['GET', '/blog/:slug*'],
      ['GET', '/docs/:slug*?'],
      ['PUT', '/grouped'],
      ['GET', '/health'],
      ['POST', '/health'],
      ['GET', '/users/:id'],
    ]);
    expect(model.endpoints.every(endpoint => endpoint.auth.details === 'no auth evidence found. A proxy or gateway may still protect it.')).toBe(true);
  });
});

it('infers App Router request bodies, query strings, and headers', async () => {
  const endpoint = (await new NextjsAdapter().scan(inputsRoot)).endpoints[0]!;
  expect(endpoint.requestBody?.contentType).toBe('application/json');
  expect(endpoint.params.map(param => [param.name, param.in]).sort()).toEqual([['*', 'header'], ['id', 'path'], ['q', 'query'], ['x-token', 'header']]);
});

it('scopes middleware auth evidence to matcher-covered endpoints', async () => {
  const endpoints = (await new NextjsAdapter().scan(authRoot)).endpoints;
  expect(endpoints.find(endpoint => endpoint.path === '/api/secure')?.auth.type).toBe('bearer');
  expect(endpoints.find(endpoint => endpoint.path === '/open')?.auth.type).toBe('none');
});

it('raises effect severity from static persistence signals', async () => {
  const endpoint = (await new NextjsAdapter().scan(effectsRoot)).endpoints[0]!;
  expect(endpoint.effect).toBe('destructive');
  expect(endpoint.effectEvidence?.signal).toBe('delete');
});

describe('Next.js Pages Router API routes', () => {
  it('derives methods from req.method and marks methodless handlers uncertain', async () => {
    const model = await new NextjsAdapter().scan(pagesRoot);
    expect(model.endpoints.filter(endpoint => endpoint.path === '/api/health').map(endpoint => endpoint.method)).toEqual(['GET', 'POST']);
    expect(model.endpoints.filter(endpoint => endpoint.path === '/api/users/:id').map(endpoint => endpoint.method).sort()).toEqual(['DELETE', 'PATCH']);
    expect(model.endpoints.filter(endpoint => endpoint.path === '/api/unknown').every(endpoint => endpoint.confidence === 'uncertain')).toBe(true);
  });
});
