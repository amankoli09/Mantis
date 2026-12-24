import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

async function scan(source: string) {
  const root = await mkdtemp(
    path.join(tmpdir(), 'mantis-fastify-effect-')
  );

  try {
    await writeFile(
      path.join(root, 'package.json'),
      JSON.stringify({
        name: 'fixture',
        dependencies: { fastify: '^5' }
      })
    );

    await writeFile(path.join(root, 'app.ts'), source);

    return await new FastifyAdapter().scan(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const prefix = `
import Fastify from 'fastify';
const app = Fastify();
`;

describe('Fastify conservative effect inference', () => {
  it('recognizes a static health response as read-only', async () => {
    const model = await scan(prefix + `
      app.get('/health', async () => ({ status: 'ok' }));
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET' && e.path === '/health'
    )?.effect).toBe('read');
  });

  it.each([
    [
      'unknown service call',
      "app.get('/health', async () => service.run());"
    ],
    [
      'unresolved global hook',
      "app.addHook('onRequest', hook); app.get('/health', async () => ({ status: 'ok' }));"
    ],
    [
      'unresolved route hook',
      "app.get('/health', { preHandler: hook }, async () => ({ status: 'ok' }));"
    ],
    [
      'unresolved plugin',
      "app.register(plugin); app.get('/health', async () => ({ status: 'ok' }));"
    ],
    [
      'escaped Fastify instance',
      "configure(app); app.get('/health', async () => ({ status: 'ok' }));"
    ],
    [
      'dynamic route options',
      "app.get('/health', { ...options }, async () => ({ status: 'ok' }));"
    ],
    [
      'handler parameter with side effects',
      "app.get('/health', async (req = mutate()) => ({ status: 'ok' }));"
    ]
  ])('keeps %s unknown', async (_name, source) => {
    const model = await scan(prefix + source);

    expect(model.endpoints.find(
      e => e.method === 'GET' && e.path === '/health'
    )?.effect).toBe('unknown');
  });
});

describe('Fastify effect inference edge cases', () => {
  it('recognizes multiple static GET routes', async () => {
    const model = await scan(prefix + `
      app.get('/health', () => ({ status: 'ok' }));
      app.get('/version', () => ({ version: '1.0' }));
    `);

    const routes = model.endpoints.filter(e => e.method === 'GET');

    expect(routes).toHaveLength(2);
    expect(routes.every(e => e.effect === 'read')).toBe(true);
  });

  it('recognizes a literal return statement', async () => {
    const model = await scan(prefix + `
      app.get('/health', async () => {
        return { status: 'ok', values: [1, 2, 3] };
      });
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.effect).toBe('read');
  });

  it.each([
    ['POST', "app.post('/health', () => ({ ok: true }));"],
    ['DELETE', "app.delete('/health', () => ({ ok: true }));"],
    ['filesystem mutation', "app.get('/health', () => fs.unlinkSync('file'));"],
    ['database mutation', "app.get('/health', () => db.users.deleteMany());"],
    ['state mutation', "app.get('/health', () => counter++);"],
    ['object getter', "app.get('/health', () => ({ get value() { return mutate(); } }));"],
    ['dynamic object spread', "app.get('/health', () => ({ ...external }));"],
    ['custom serialization', "app.get('/health', () => ({ toJSON: mutate }));"]
  ])('does not classify %s as read-only', async (_name, source) => {
    const model = await scan(prefix + source);

    expect(model.endpoints.some(
      e => e.path === '/health'
    )).toBe(true);

    expect(model.endpoints.filter(
      e => e.path === '/health'
    ).every(e => e.effect === 'unknown')).toBe(true);
  });
});

describe('Fastify standalone application effects', () => {
  it('recognizes static responses in an application with a listener', async () => {
    const model = await scan(prefix + `
      app.get('/health', async () => ({ status: 'ok' }));

      app.listen({
        host: '127.0.0.1',
        port: 3000
      });
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.effect).toBe('read');
  });

  it('recognizes a named static response handler', async () => {
    const model = await scan(prefix + `
      async function health() {
        return { status: 'ok' };
      }

      app.get('/health', health);
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.effect).toBe('read');
  });

  it('keeps mutations unknown while recognizing an independent health route', async () => {
    const model = await scan(prefix + `
      app.get('/health', async () => ({ status: 'ok' }));

      app.post('/users', async req => {
        return db.users.create(req.body);
      });
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.effect).toBe('read');

    expect(model.endpoints.find(
      e => e.method === 'POST'
    )?.effect).toBe('unknown');
  });

  it('does not trust dynamic listener options', async () => {
    const model = await scan(prefix + `
      app.get('/health', async () => ({ status: 'ok' }));
      app.listen(getConfig());
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.effect).toBe('unknown');
  });

  it('keeps routes unknown when a global hook exists', async () => {
    const model = await scan(prefix + `
      app.addHook('onRequest', modifyDatabase);

      app.get('/health', async () => ({ status: 'ok' }));

      app.listen({
        host: '127.0.0.1',
        port: 3000
      });
    `);

    expect(model.endpoints.find(
      e => e.method === 'GET'
    )?.effect).toBe('unknown');
  });
});
