import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NextjsAdapter } from '../src/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/nextjs/app-router-basic/app');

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
