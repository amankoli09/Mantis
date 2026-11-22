import path from 'node:path';
import os from 'node:os';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../adapter-fastify/src/index.js';

const root = path.resolve(__dirname, 'fastify-app');

describe('Fastify runtime oracle', () => {
  it('matches the framework route table for direct and imported routes', async () => {
    const { app, routes } = await import('./fastify-app/app.js');
    try {
      await app.ready();
      const actual = (await new FastifyAdapter().scan(root)).endpoints
        .map((endpoint) => `${endpoint.method} ${endpoint.path}`).sort();
      expect(actual).toEqual([...routes].sort());
      expect((await app.inject('/api/users/42')).json()).toEqual({ id: '42' });

      // A changed fixture must disagree with the original live route table.
      const mutated = await mkdtemp(path.join(os.tmpdir(), 'mantis-oracle-mutation-'));
      try {
        await cp(root, mutated, { recursive: true });
        const file = path.join(mutated, 'users.js');
        await writeFile(file, (await readFile(file, 'utf8')).replace('/users/:id', '/members/:id'));
        const changed = (await new FastifyAdapter().scan(mutated)).endpoints
          .map((endpoint) => `${endpoint.method} ${endpoint.path}`).sort();
        expect(changed).not.toEqual([...routes].sort());
      } finally {
        await rm(mutated, { recursive: true, force: true });
      }
    } finally {
      await app.close();
    }
  });
});
