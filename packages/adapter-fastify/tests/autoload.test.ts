import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(root =>
      rm(root, { recursive: true, force: true })
    )
  );
});

async function scan(files: Record<string, string>) {
  const root = await mkdtemp(
    path.join(tmpdir(), 'mantis-fastify-autoload-')
  );

  roots.push(root);

  for (const [file, source] of Object.entries(files)) {
    const target = path.join(root, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, source);
  }

  const adapter = new FastifyAdapter();
  const model = await adapter.scan(root);

  expect(await adapter.scan(root)).toEqual(model);

  return model;
}

describe('Fastify autoload discovery', () => {
  it.each(['fastify-autoload', '@fastify/autoload'])(
    'discovers nested routes using %s',
    async (autoload) => {
      const model = await scan({
        'src/app.ts': `
          import Fastify from 'fastify';
          import autoload from '${autoload}';
          import path from 'node:path';

          export default function build() {
            const app = Fastify();
            app.register(autoload, {
              dir: path.join(__dirname, 'routes')
            });
            return app;
          }
        `,
        'src/routes/user/getUser.ts': `
          export default async function routes(app) {
            app.get('/:userId', async () => ({}));
          }
        `,
      });

      const route = model.endpoints.find(
        e => e.method === 'GET' && e.path === '/user/:userId'
      );

      expect(route).toBeDefined();
      expect(route?.mountChain?.length).toBeGreaterThan(0);
    }
  );

  it('does not guess routes from a dynamic autoload directory', async () => {
    const model = await scan({
      'app.ts': `
        import Fastify from 'fastify';
        import autoload from '@fastify/autoload';
        const app = Fastify();
        app.register(autoload, { dir: process.env.ROUTES });
      `,
      'routes/users.ts': `
        export default async function routes(app) {
          app.get('/users', async () => ({}));
        }
      `,
    });

    expect(model.endpoints).toHaveLength(0);
    expect(model.diagnostics.some(d => d.code === 'MT-R005')).toBe(true);
  });
});

describe('Fastify advanced autoload discovery', () => {
  it('discovers chained autoload inside a CommonJS wrapped plugin', async () => {
    const model = await scan({
      'index.js': `
        const startServer = require('./server');
        async function main() {
          const config = await getConfig();
          const app = require('fastify')(config.fastifyInit);
          app.register(startServer, config);
        }
        main();
      `,
      'test/setup.js': `
        const startServer = require('../server');
        async function start() {
          const config = await getConfig();
          const app = require('fastify')(config.fastifyInit);
          app.register(startServer, config);
          return app;
        }
        module.exports = start;
      `,
      'server.js': `
        const fp = require('fastify-plugin');
        const path = require('path');
        const autoload = require('@fastify/autoload');
        const cors = require('@fastify/cors');

        async function plugin(app, config) {
          app.register(cors, {})
            .register(autoload, {
              dir: path.join(__dirname, 'routes'),
              options: config,
              dirNameRoutePrefix: false
            });
        }

        module.exports = fp(plugin);
      `,
      'routes/articles/index.js': `
        const fp = require('fastify-plugin');

        async function routes(app, options) {
          app.route({
            method: 'GET',
            path: options.prefix + 'articles',
            handler: async () => ({})
          });
        }

        module.exports = fp(routes);
      `,
    });

    const routes = model.endpoints.filter(
      e => e.method === 'GET' && e.path.includes('articles')
    );

    expect(routes).toHaveLength(1);
    expect(routes[0]?.confidence).toBe('uncertain');
    expect(routes[0]?.provenance.kind).toBe('unresolved');
    expect(routes[0]?.mountChain?.length).toBeGreaterThanOrEqual(2);
    expect(routes[0]?.path).not.toBe('/articles');
    expect(routes[0]?.path).not.toBe('/api/articles');
  });

  it('respects disabled directory name prefixes', async () => {
    const model = await scan({
      'app.js': `
        import Fastify from 'fastify';
        import autoload from '@fastify/autoload';
        import path from 'node:path';
        const app = Fastify();

        app.register(autoload, {
          dir: path.join(__dirname, 'routes'),
          dirNameRoutePrefix: false
        });
      `,
      'routes/users/index.js': `
        export default async function routes(app) {
          app.get('/profile', async () => ({}));
        }
      `,
    });

    expect(model.endpoints.some(
      e => e.method === 'GET' && e.path === '/profile'
    )).toBe(true);

    expect(model.endpoints.some(
      e => e.path === '/users/profile'
    )).toBe(false);
  });

  it('does not discover sibling plugins when an index exists', async () => {
    const model = await scan({
      'app.js': `
        import Fastify from 'fastify';
        import autoload from '@fastify/autoload';
        import path from 'node:path';
        const app = Fastify();

        app.register(autoload, {
          dir: path.join(__dirname, 'routes')
        });
      `,
      'routes/index.js': `
        export default async function routes(app) {
          app.get('/included', async () => ({}));
        }
      `,
      'routes/ignored.js': `
        export default async function routes(app) {
          app.get('/ignored', async () => ({}));
        }
      `,
    });

    expect(model.endpoints.some(
      e => e.path === '/included'
    )).toBe(true);

    expect(model.endpoints.some(
      e => e.path === '/ignored'
    )).toBe(false);
  });
});

describe('Fastify bootstrap route discovery', () => {
  it('resolves imported route functions through a bounded bootstrap loop', async () => {
    const model = await scan({
      'app.ts': `
        import Fastify from 'fastify';
        import { registerHealth } from './health';
        import { registerUsers } from './users';
        import { registerUnused } from './unused';

        const bootstrapPlan = {
          routes: [registerHealth, registerUsers]
        };

        async function runSteps(app, steps) {
          for (const step of steps) {
            await step(app);
          }
        }

        export async function build(options = {}) {
          const app = Fastify();

          const routes = options.prisma === false
            ? [registerHealth]
            : bootstrapPlan.routes;

          await runSteps(app, routes);
          return app;
        }
      `,
      'health.ts': `
        export async function registerHealth(app) {
          app.get('/health', async () => ({}));
        }
      `,
      'users.ts': `
        export async function registerUsers(app) {
          app.get('/users', async () => []);
          app.post('/users', async () => ({}));
        }
      `,
      'unused.ts': `
        export async function registerUnused(app) {
          app.get('/unused', async () => ({}));
        }
      `,
    });

    expect(model.endpoints.map(
      e => e.method + ' ' + e.path
    ).sort()).toEqual([
      'GET /health',
      'GET /users',
      'POST /users'
    ]);

    expect(model.endpoints.every(
      e => e.confidence === 'uncertain'
    )).toBe(true);

    expect(model.endpoints.every(
      e => (e.mountChain?.length ?? 0) > 0
    )).toBe(true);
  });

  it('does not guess route functions from an unknown bootstrap array', async () => {
    const model = await scan({
      'app.ts': `
        import Fastify from 'fastify';
        import { registerUsers } from './users';

        async function runSteps(app, steps) {
          for (const step of steps) {
            await step(app);
          }
        }

        const app = Fastify();
        runSteps(app, getUnknownSteps());
      `,
      'users.ts': `
        export async function registerUsers(app) {
          app.get('/users', async () => []);
        }
      `,
    });

    expect(model.endpoints).toHaveLength(0);
  });
});

describe('Fastify discovery safety', () => {
  it('rejects parent traversal in an autoload directory', async () => {
    const model = await scan({
      'src/app.js': `
        import Fastify from 'fastify';
        import autoload from '@fastify/autoload';
        import path from 'node:path';
        const app = Fastify();

        app.register(autoload, {
          dir: path.join(__dirname, '..', 'routes')
        });
      `,
      'routes/users.js': `
        export default async function routes(app) {
          app.get('/users', async () => []);
        }
      `,
    });

    expect(model.endpoints).toHaveLength(0);
  });

  it('does not treat a shadowed path object as node:path', async () => {
    const model = await scan({
      'app.js': `
        import Fastify from 'fastify';
        import autoload from '@fastify/autoload';

        function build(path) {
          const app = Fastify();
          app.register(autoload, {
            dir: path.join(__dirname, 'routes')
          });
          return app;
        }
      `,
      'routes/users.js': `
        export default async function routes(app) {
          app.get('/users', async () => []);
        }
      `,
    });

    expect(model.endpoints).toHaveLength(0);
  });

  it('does not infer routes from a mutated bootstrap array', async () => {
    const model = await scan({
      'app.ts': `
        import Fastify from 'fastify';
        import { users } from './users';

        async function runSteps(app, steps) {
          for (const step of steps) {
            await step(app);
          }
        }

        const app = Fastify();
        const steps = [users];
        steps.pop();
        runSteps(app, steps);
      `,
      'users.ts': `
        export async function users(app) {
          app.get('/users', async () => []);
        }
      `,
    });

    expect(model.endpoints).toHaveLength(0);
  });
});

describe('Fastify modern ESM discovery', () => {
  it('discovers autoload routes through an inline wrapped ESM plugin', async () => {
    const model = await scan({
      'package.json': JSON.stringify({
        type: 'module',
        directories: { test: 'test' }
      }),
      'src/server.ts': `
        import Fastify from 'fastify';
        import fp from 'fastify-plugin';
        import serviceApp from './app.js';

        const app = Fastify();

        async function init() {
          app.register(fp(serviceApp));
          await app.ready();
        }

        init();
      `,
      'src/app.ts': `
        import path from 'node:path';
        import autoload from '@fastify/autoload';

        export default async function serviceApp(app, opts) {
          delete opts.skipOverride;

          app.register(autoload, {
            dir: path.join(import.meta.dirname, 'routes'),
            autoHooks: true,
            cascadeHooks: true,
            options: { ...opts }
          });
        }
      `,
      'src/routes/api/auth/index.ts': `
        const plugin = async (app) => {
          app.post('/login', async () => ({}));
        };

        export default plugin;
      `,
      'src/routes/home.ts': `
        const plugin = async (app) => {
          app.get('/', async () => ({}));
        };

        export default plugin;
      `,
      'test/error.test.ts': `
        import Fastify from 'fastify';
        const app = Fastify();
        app.get('/error', async () => ({}));
      `,
    });

    expect(model.endpoints.some(
      e => e.method === 'POST' && e.path === '/api/auth/login'
    )).toBe(true);

    expect(model.endpoints.some(
      e => e.method === 'GET' && e.path === '/'
    )).toBe(true);

    expect(model.endpoints.some(
      e => e.path === '/error'
    )).toBe(false);

    expect(model.endpoints.every(
      e => e.confidence === 'uncertain'
    )).toBe(true);
  });

  it('excludes the test directory declared in package.json', async () => {
    const model = await scan({
      'package.json': JSON.stringify({
        directories: { test: 'checks' }
      }),
      'app.ts': `
        import Fastify from 'fastify';
        const app = Fastify();
        app.get('/health', async () => ({}));
      `,
      'checks/api.test.ts': `
        import Fastify from 'fastify';
        const app = Fastify();
        app.get('/test-only', async () => ({}));
      `,
    });

    expect(model.endpoints.some(
      e => e.path === '/health'
    )).toBe(true);

    expect(model.endpoints.some(
      e => e.path === '/test-only'
    )).toBe(false);
  });
});

describe('Fastify CLI application discovery', () => {
  it('discovers CLI-mounted plugins and static autoPrefix metadata', async () => {
    const model = await scan({
      'package.json': JSON.stringify({
        main: 'app.js',
        type: 'module',
        scripts: {
          start: 'fastify start -l info app.js'
        },
        dependencies: {
          fastify: '^4',
          'fastify-cli': '^5',
          '@fastify/autoload': '^5',
          desm: '^1'
        }
      }),
      'app.js': `
        import autoload from '@fastify/autoload';
        import { join } from 'desm';

        export default async function app(fastify, opts) {
          await fastify.register(autoload, {
            dir: join(import.meta.url, 'routes'),
            dirNameRoutePrefix: false,
            options: Object.assign({}, opts)
          });
        }
      `,
      'routes/admin.js': `
        export const autoPrefix = '/_app';

        export default async function admin(app) {
          app.route({
            method: 'GET',
            path: '/status',
            handler: async () => ({})
          });
        }
      `,
      'routes/redirect/index.js': `
        export default async function redirect(app) {
          app.get('/*', async () => ({}));
        }
      `,
    });

    expect(model.endpoints.some(
      e => e.method === 'GET' && e.path === '/_app/status'
    )).toBe(true);

    expect(model.endpoints.some(
      e => e.method === 'GET' && e.path === '/*'
    )).toBe(true);

    expect(model.endpoints.every(
      e => e.confidence === 'uncertain'
    )).toBe(true);
  });

  it('does not assume an unmounted default export is a Fastify application', async () => {
    const model = await scan({
      'package.json': JSON.stringify({
        main: 'app.js'
      }),
      'app.js': `
        export default async function app(server) {
          server.get('/unmounted', async () => ({}));
        }
      `,
    });

    expect(model.endpoints).toHaveLength(0);
  });
});
