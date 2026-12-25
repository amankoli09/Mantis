import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

async function scan(source: string) {
  const root = await mkdtemp(
    path.join(tmpdir(), 'mantis-fastify-params-')
  );

  try {
    await writeFile(path.join(root, 'package.json'),
      JSON.stringify({
        name: 'fixture',
        dependencies: { fastify: '^5' }
      })
    );

    await writeFile(path.join(root, 'app.ts'), `
      import Fastify from 'fastify';
      const app = Fastify();
      ${source}
    `);

    return await new FastifyAdapter().scan(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe('Fastify request parameter inference', () => {
  it('extracts query parameters', async () => {
    const model = await scan(`
      app.get('/users', async request => {
        return request.query.page;
      });
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'page',
      in: 'query',
      required: 'unknown',
      provenance: expect.objectContaining({
        kind: 'inferred',
        line: expect.any(Number)
      })
    }));
  });

  it('extracts body parameters', async () => {
    const model = await scan(`
      app.post('/users', async req => {
        return req.body.email;
      });
    `);

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'email',
      in: 'body',
      required: 'unknown'
    }));
  });

  it('extracts literal bracket notation', async () => {
    const model = await scan(`
      app.get('/users', async req => {
        return req.headers['x-api-key'];
      });
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'x-api-key',
      in: 'header'
    }));
  });

  it('resolves request parameters in a named handler', async () => {
    const model = await scan(`
      async function handler(input) {
        return input.query.limit;
      }

      app.get('/users', handler);
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'limit',
      in: 'query'
    }));
  });

  it('avoids duplicate parameters', async () => {
    const model = await scan(`
      app.get('/users/:id', async req => {
        return {
          id: req.params.id,
          first: req.query.page,
          second: req.query.page
        };
      });
    `);

    const params = model.endpoints.find(
      e => e.method === 'GET'
    )?.params ?? [];

    expect(params.filter(p => p.name === 'id')).toHaveLength(1);
    expect(params.filter(p => p.name === 'page')).toHaveLength(1);
  });

  it('does not guess dynamic property names', async () => {
    const model = await scan(`
      app.get('/users', async req => {
        return req.query[key];
      });
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.params).toEqual([]);
  });

  it('does not confuse shadowed bindings with the request', async () => {
    const model = await scan(`
      app.get('/users', async req => {
        {
          const req = { query: { fake: 1 } };
          return req.query.fake;
        }
      });
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.params).toEqual([]);
  });
});

describe('Fastify request destructuring and aliases', () => {
  it('extracts destructured body fields', async () => {
    const model = await scan(`
      app.post('/users', async req => {
        const { email, password } = req.body;
        return { email, password };
      });
    `);

    const params = model.endpoints.find(
      e => e.method === 'POST'
    )?.params ?? [];

    expect(params.map(p => p.name).sort())
      .toEqual(['email', 'password']);

    expect(params.every(p => p.in === 'body')).toBe(true);
  });

  it('extracts renamed destructured fields', async () => {
    const model = await scan(`
      app.get('/users', async req => {
        const { page: currentPage } = req.query;
        return currentPage;
      });
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'page',
      in: 'query'
    }));
  });

  it('extracts parameters through a constant alias', async () => {
    const model = await scan(`
      app.get('/users', async req => {
        const query = req.query;
        return query.limit;
      });
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.params).toContainEqual(expect.objectContaining({
      name: 'limit',
      in: 'query'
    }));
  });

  it('does not infer from a reassigned alias', async () => {
    const model = await scan(`
      app.get('/users', async req => {
        let query = req.query;
        query = { fake: 1 };
        return query.fake;
      });
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.params).toEqual([]);
  });

  it('does not invent undeclared URL path parameters', async () => {
    const model = await scan(`
      app.get('/users/:id', async req => {
        return req.params.other;
      });
    `);

    const params = model.endpoints.find(
      e => e.method === 'GET'
    )?.params ?? [];

    expect(params.map(p => p.name)).toEqual(['id']);
  });
});
