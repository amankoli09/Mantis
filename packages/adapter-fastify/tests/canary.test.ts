import { access } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

describe('Fastify scan isolation', () => {
  it('discovers the fixture without executing its top-level code', async () => {
    const root = path.resolve(__dirname, '../../../fixtures/fastify/canary');
    const marker = path.join(root, 'EXECUTED.marker');
    await expect(access(marker)).rejects.toMatchObject({code:'ENOENT'});
    const first = await new FastifyAdapter().scan(root);
    const second = await new FastifyAdapter().scan(root);
    expect(second).toStrictEqual(first);
    expect(first.endpoints.some(e => e.method === 'GET' && e.path === '/canary')).toBe(true);
    await expect(access(marker)).rejects.toMatchObject({code:'ENOENT'});
  });
});
