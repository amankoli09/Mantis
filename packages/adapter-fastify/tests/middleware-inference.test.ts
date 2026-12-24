import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

async function scan(source: string) {
  const root = await mkdtemp(
    path.join(tmpdir(), 'mantis-fastify-middleware-')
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

describe('Fastify middleware inference', () => {
  it('extracts a named preHandler hook', async () => {
    const model = await scan(`
      async function authenticate() {}

      app.get('/users', {
        preHandler: authenticate
      }, async () => []);
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.middleware).toContainEqual(expect.objectContaining({
      name: 'authenticate'
    }));
  });

  it('preserves hook array order', async () => {
    const model = await scan(`
      app.get('/users', {
        preHandler: [authenticate, validateUser]
      }, async () => []);
    `);

    const middleware = model.endpoints.find(
      e => e.method === 'GET'
    )?.middleware ?? [];

    expect(middleware.map(item =>
      typeof item === 'string' ? item : item.name
    )).toEqual(['authenticate', 'validateUser']);
  });

  it('recognizes instance-based hooks', async () => {
    const model = await scan(`
      app.get('/users', {
        onRequest: [app.authenticate]
      }, async () => []);
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.middleware).toContainEqual(expect.objectContaining({
      name: 'app.authenticate'
    }));
  });

  it('supports route object hooks', async () => {
    const model = await scan(`
      app.route({
        method: 'GET',
        url: '/users',
        preValidation: validateUser,
        handler: async () => []
      });
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.middleware).toContainEqual(expect.objectContaining({
      name: 'validateUser'
    }));
  });

  it('does not assume authentication based on a name', async () => {
    const model = await scan(`
      async function authenticate() {}

      app.get('/users', {
        preHandler: authenticate
      }, async () => []);
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.auth.type).toBe('unknown');
  });

  it('does not guess dynamic hook arrays', async () => {
    const model = await scan(`
      app.get('/users', {
        preHandler: getHooks()
      }, async () => []);
    `);

    const route = model.endpoints.find(
      e => e.method === 'GET'
    );

    expect(route?.middleware).toEqual([]);
    expect(route?.auth.type).toBe('unknown');
  });
});

describe('Fastify audit compatibility', () => {
  it('does not treat unrelated route hooks as global authentication middleware', async () => {
    const model = await scan(`
      app.get('/public', async () => ({}));

      app.get('/private', {
        preHandler: async () => {}
      }, async () => ({}));
    `);

    const { analyzeAuthAudit } = await import('@mantis/core');
    const audit = analyzeAuthAudit(model);

    expect(JSON.stringify(audit))
      .not.toContain('"before-middleware"');
  });
});

describe('Fastify authentication evidence', () => {
  it('records a direct JWT verification hook', async () => {
    const model = await scan(`
      app.get('/private', {
        preHandler: async req => {
          await req.jwtVerify();
        }
      }, async () => ({}));
    `);

    const route = model.endpoints.find(
      e => e.method === 'GET'
    );

    expect(route?.auth.type).toBe('unknown');

    expect(route?.auth.evidence).toMatchObject({
      signal: 'fastify:jwtVerify-unverified',
      line: expect.any(Number)
    });
  });

  it('recognizes a named JWT verification hook', async () => {
    const model = await scan(`
      async function authenticate(req) {
        await req.jwtVerify();
      }

      app.get('/private', {
        onRequest: authenticate
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.auth.evidence?.signal)
      .toBe('fastify:jwtVerify-unverified');
  });

  it('recognizes JWT verification with a throwing catch', async () => {
    const model = await scan(`
      async function authenticate(req) {
        try {
          await req.jwtVerify();
        } catch (error) {
          throw error;
        }
      }

      app.get('/private', {
        preHandler: authenticate
      }, async () => ({}));
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.auth.evidence?.signal)
      .toBe('fastify:jwtVerify-unverified');
  });

  it('does not confuse optional JWT with enforced authentication', async () => {
    const model = await scan(`
      app.get('/users', {
        preHandler: async req => {
          try {
            await req.jwtVerify();
          } catch (error) {}
        }
      }, async () => []);
    `);

    const route = model.endpoints.find(
      e => e.method === 'GET'
    );

    expect(route?.auth.type).toBe('unknown');
    expect(route?.auth.evidence).toBeUndefined();
  });

  it('does not infer authentication from an unrelated receiver', async () => {
    const model = await scan(`
      app.get('/users', {
        preHandler: async req => {
          await unrelated.jwtVerify();
        }
      }, async () => []);
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.auth.evidence).toBeUndefined();
  });

  it('does not report unverified JWT evidence as confirmed authentication', async () => {
    const model = await scan(`
      app.get('/private', {
        preHandler: async req => {
          await req.jwtVerify();
        }
      }, async () => ({}));
    `);

    const { analyzeAuthAudit } = await import('@mantis/core');
    const audit = analyzeAuthAudit(model);

    expect(audit.summary.withAuthEvidence).toBe(0);
  });
});
