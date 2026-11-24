import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });

async function scan(source: string) {
  const root = await mkdtemp(path.join(tmpdir(), 'mantis-fastify-'));
  roots.push(root);
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture', dependencies: { fastify: '^5' } }));
  await writeFile(path.join(root, 'app.ts'), source);
  const adapter = new FastifyAdapter();
  const model = await adapter.scan(root);
  expect(await adapter.scan(root)).toEqual(model);
  return model;
}

describe('Fastify direct routes', () => {
  it('reports autoload registrations with a source-located incomplete-discovery diagnostic', async () => {
    const model = await scan(`import Fastify from 'fastify';\nimport autoload from '@fastify/autoload';\nconst app = Fastify();\napp.register(autoload, { dir: './plugins' });`);
    expect(model.diagnostics.some(d => d.line === 4 && d.message.includes('Autoload may register routes not included in this scan'))).toBe(true);
  });
  it.each([
    ['arrow', 'const users = async api => { api.get("/users", () => {}); };'],
    ['function expression', 'const users = async function (api) { api.get("/users", () => {}); };'],
  ])('resolves a unique local const %s plugin', async (_kind, declaration) => {
    const model = await scan(`import Fastify from 'fastify';\nconst app = Fastify();\n${declaration}\napp.register(users, { prefix: '/api' });`);
    const route = model.endpoints.find(e => e.method === 'GET' && e.path === '/api/users');
    expect(route?.confidence).toBe('confirmed');
    expect(route?.mountChain?.map(m => m.line)).toEqual([4]);
  });

  it('does not resolve a const plugin registered before initialization', async () => {
    const model = await scan(`import Fastify from 'fastify';\nconst app = Fastify();\napp.register(users, { prefix: '/api' });\nconst users = async api => { api.get('/users', () => {}); };`);
    expect(model.endpoints.some(e => e.path === '/api/users')).toBe(false);
    expect(model.diagnostics.some(d => d.message.includes('plugin registration'))).toBe(true);
  });

  it('resolves a named same-file plugin registered after its declaration', async () => {
    const model = await scan(`import Fastify from 'fastify';
const app = Fastify();
async function users(api) { api.get('/users', () => {}); }
app.register(users, { prefix: '/api' });`);
    const route = model.endpoints.find(e => e.method === 'GET' && e.path === '/api/users');
    expect(route?.confidence).toBe('confirmed');
    expect(route?.mountChain?.map(m => m.line)).toEqual([4]);
  });

  it('does not guess when a named plugin is registered more than once', async () => {
    const model = await scan(`import Fastify from 'fastify';
const app = Fastify();
async function users(api) { api.get('/users', () => {}); }
app.register(users, { prefix: '/a' });
app.register(users, { prefix: '/b' });`);
    expect(model.endpoints.some(e => e.path === '/a/users' || e.path === '/b/users')).toBe(false);
    expect(model.diagnostics.some(d => d.message.includes('plugin registration'))).toBe(true);
  });

  it('does not confirm a named plugin registered through a logical condition', async () => {
    const model = await scan(`import Fastify from 'fastify';
const app = Fastify();
async function users(api) { api.get('/users', () => {}); }
enabled && app.register(users, { prefix: '/api' });`);
    expect(model.endpoints.some(e => e.path === '/api/users')).toBe(false);
    expect(model.diagnostics.some(d => d.message.includes('plugin registration'))).toBe(true);
  });

  it('marks an inline plugin registered through a logical condition uncertain', async () => {
    const model = await scan(`import Fastify from 'fastify'; const app = Fastify(); enabled && app.register(async api => { api.get('/users', () => {}); }, { prefix: '/api' });`);
    expect(model.endpoints.find(e => e.method === 'GET' && e.path === '/api/users')?.confidence).toBe('uncertain');
    expect(model.diagnostics.some(d => d.message.includes('plugin registration'))).toBe(true);
  });

  it('resolves nested inline plugin prefixes with mount evidence', async () => {
    const model = await scan(`import Fastify from 'fastify';
const app = Fastify();
app.register(async function (api) {
  api.register(async function (v1) {
    v1.get('/users', () => {});
  }, { prefix: '/v1' });
}, { prefix: '/api' });`);
    const route = model.endpoints.find(e => e.method === 'GET' && e.path === '/api/v1/users');
    expect(route?.confidence).toBe('confirmed');
    expect(route?.mountChain?.map(m => m.line)).toEqual([3, 4]);
  });

  it('does not treat an unrelated function parameter as a Fastify plugin', async () => {
    const model = await scan(`import Fastify from 'fastify';
const app = Fastify();
function unrelated(api) { api.get('/not-a-route', () => {}); }
app.get('/real', () => {});`);
    expect(model.endpoints.some(e => e.path === '/not-a-route')).toBe(false);
  });

  it('reports dynamically prefixed inline plugins without inventing mounted paths', async () => {
    const model = await scan(`import Fastify from 'fastify';
const app = Fastify();
app.register(async function (api) { api.get('/users', () => {}); }, { prefix: process.env.PREFIX });`);
    expect(model.endpoints.some(e => e.path === '/users')).toBe(false);
    expect(model.diagnostics.some(d => d.message.includes('plugin registration') && d.line === 3)).toBe(true);
  });

  it('marks routes under a dynamic inline prefix uncertain', async () => {
    const model = await scan(`import Fastify from 'fastify'; const app = Fastify(); app.register(async api => { api.get('/users', () => {}); }, { prefix: process.env.PREFIX });`);
    const route = model.endpoints.find(e => e.method === 'GET' && e.path.endsWith('/users'));
    expect(route?.confidence).toBe('uncertain');
    expect(route?.confidenceReason).toBe('MT-R003');
    expect(model.diagnostics.some(d => d.code === 'MT-R003')).toBe(true);
  });

  it('does not invent path parameters from a dynamic prefix expression', async () => {
    const model = await scan(`import Fastify from 'fastify'; const app = Fastify(); app.register(async api => { api.get('/users', () => {}); }, { prefix: choose({key:value}) });`);
    const route = model.endpoints.find(e => e.method === 'GET' && e.path.endsWith('/users'));
    expect(route?.params).toEqual([]);
  });

  it('does not guess computed registration options', async () => {
    const model = await scan(`import Fastify from 'fastify';
const app = Fastify();
app.register(async function (api) { api.get('/users', () => {}); }, { [key]: '/api' });`);
    expect(model.endpoints.some(e => e.path === '/users')).toBe(false);
    expect(model.diagnostics.some(d => d.message.includes('plugin registration') && d.line === 3)).toBe(true);
  });

  it('reports the additional alias for a prefixed plugin root route by default', async () => {
    const model = await scan(`import Fastify from 'fastify';
const app = Fastify();
app.register(async function (api) { api.get('/', () => {}); }, { prefix: '/api' });`);
    expect(model.endpoints.filter(e => e.method === 'GET').map(e => e.path)).toEqual(['/api']);
    expect(model.diagnostics.some(d => d.message.includes('root alias'))).toBe(true);
  });

  it.each([['slash', ['/api/']], ['no-slash', ['/api']], ['both', ['/api']]])('honors root prefixTrailingSlash %s', async (mode, expected) => {
    const model = await scan(`import Fastify from 'fastify'; const app = Fastify(); app.register(async function (api) { api.get('/', { prefixTrailingSlash: '${mode}' }, () => {}); }, { prefix: '/api' });`);
    expect(model.endpoints.filter(e => e.method === 'GET').map(e => e.path)).toEqual(expected);
  });

  it('reports a dynamic root slash mode without guessing aliases', async () => {
    const model = await scan(`import Fastify from 'fastify'; const app = Fastify(); app.register(async function (api) { api.get('/', { prefixTrailingSlash: mode }, () => {}); }, { prefix: '/api' });`);
    expect(model.endpoints.filter(e => e.method === 'GET')).toHaveLength(0);
    expect(model.diagnostics.some(d => d.message.includes('plugin root'))).toBe(true);
  });

  it('does not assume a nested function is executed during plugin registration', async () => {
    const model = await scan(`import Fastify from 'fastify';
const app = Fastify();
app.register(async function (api) { function later() { api.get('/hidden', () => {}); } }, { prefix: '/api' });`);
    expect(model.endpoints.some(e => e.path === '/api/hidden')).toBe(false);
    expect(model.diagnostics.some(d => d.message.includes('nested function') && d.line === 3)).toBe(true);
  });

  it('extracts static routes, constants and inferred HEAD deterministically', async () => {
    const model = await scan(`import Fastify from 'fastify';
const app = Fastify();
const base = '/users';
function handler() {}
app.get(base + '/:id', handler);
app.route({ method: ['POST', 'PUT'], url: '/users', handler });`);
    expect(model.endpoints.map(e => `${e.method} ${e.path}`)).toEqual([
      'POST /users', 'PUT /users', 'GET /users/:id', 'HEAD /users/:id',
    ]);
    expect(model.endpoints.find(e => e.method === 'HEAD')?.provenance.kind).toBe('inferred');
    expect(new Set(model.endpoints.map(e => e.id)).size).toBe(model.endpoints.length);
  });

  it('honors HEAD opt-outs and explicit HEAD', async () => {
    const model = await scan(`import Fastify from 'fastify';
const app = Fastify({ exposeHeadRoutes: false });
app.get('/a', () => {});
app.get('/b', { exposeHeadRoute: false }, () => {});
app.head('/a', () => {});`);
    expect(model.endpoints.filter(e => e.method === 'HEAD').map(e => e.path)).toEqual(['/a']);
    expect(model.endpoints.find(e => e.method === 'HEAD')?.provenance.kind).not.toBe('inferred');
  });

  it('reports unsupported all and dynamic paths without claiming certainty', async () => {
    const model = await scan(`import Fastify from 'fastify';
const app = Fastify();
app.all('/all', () => {});
app.get(process.env.PATHNAME, () => {});`);
    expect(model.diagnostics.some(d => d.code === 'MT-R005')).toBe(true);
    expect(model.endpoints.some(e => e.confidence === 'uncertain' && e.confidenceReason === 'MT-R003')).toBe(true);
  });

  it('warns about plugin routes, conditional registrations and unsupported path matching', async () => {
    const model = await scan(`import Fastify from 'fastify';
const app = Fastify();
app.register(plugin);
if (flag) app.get('/files/*', () => {});
app.get('/n/:id(\\\\d+)', () => {});`);
    expect(model.diagnostics.some(d => d.message.includes('plugin registration'))).toBe(true);
    expect(model.endpoints.filter(e => e.method === 'GET').every(e => e.confidence === 'uncertain')).toBe(true);
  });

  it('does not infer HEAD when the option is dynamic and reports the uncertainty', async () => {
    const model = await scan(`import Fastify from 'fastify'; const app = Fastify(options); app.get('/a', () => {});`);
    expect(model.endpoints.some(e => e.method === 'HEAD')).toBe(false);
    expect(model.diagnostics.some(d => d.message.includes('dynamic exposeHeadRoute'))).toBe(true);
  });

  it('prefers an explicit HEAD regardless of source order', async () => {
    const model = await scan(`import Fastify from 'fastify'; const app = Fastify(); app.get('/a', () => {}); app.head('/a', () => {});`);
    const heads = model.endpoints.filter(e => e.method === 'HEAD');
    expect(heads).toHaveLength(1);
    expect(heads[0]?.provenance.kind).not.toBe('inferred');
  });

  it('records inline and local handler locations and reports imported handlers', async () => {
    const model = await scan(`import Fastify from 'fastify';
import imported from './handler';
const app = Fastify();
function local() {}
app.post('/named', local);
app.post('/inline', () => {});
app.post('/imported', imported);`);
    expect(model.endpoints.find(e => e.path === '/named')?.description).toMatch(/app\.ts:4:0$/);
    expect(model.endpoints.find(e => e.path === '/inline')?.description).toMatch(/app\.ts:6:\d+$/);
    expect(model.diagnostics.some(d => d.code === 'MT-I001' && d.line === 7)).toBe(true);
  });

  it('reports unresolved methods, receivers, and spread options without guessing', async () => {
    const model = await scan(`import Fastify from 'fastify';
const app = Fastify();
app.route({ method: methods, url: '/dynamic', handler: () => {} });
unknown.get('/unknown', () => {});
app.get('/spread', { ...options }, () => {});`);
    expect(model.diagnostics.some(d => d.message.includes('dynamic or unsupported route method'))).toBe(true);
    expect(model.diagnostics.some(d => d.message.includes('route receiver cannot be resolved'))).toBe(true);
    expect(model.endpoints.find(e => e.path === '/spread')?.confidence).toBe('uncertain');
    expect(model.endpoints.some(e => e.method === 'HEAD' && e.path === '/spread')).toBe(false);
    expect(model.endpoints.some(e => e.path === '/unknown')).toBe(false);
  });
});

describe('shadowed CommonJS factory', () => {
  it('does not treat a local require function as Node module loading', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-shadowed-require-'));
    try {
      await writeFile(path.join(root, 'app.js'), `function require() { return () => ({get(){}}); } const app = require('fastify')(); app.get('/fake', () => {});`);
      const model = await new FastifyAdapter().scan(root);
      expect(model.endpoints).toHaveLength(0);
    } finally { await rm(root, {recursive:true,force:true}); }
  });
});

describe('reassigned Fastify bindings', () => {
  it('does not confirm routes from a reassigned factory or application', async () => {
    const factory = await scan(`import Fastify from 'fastify'; Fastify = fake; const app = Fastify(); app.get('/fake', () => {});`);
    expect(factory.endpoints).toHaveLength(0);
    const instance = await scan(`import Fastify from 'fastify'; let app = Fastify(); app = fake; app.get('/fake', () => {});`);
    expect(instance.endpoints).toHaveLength(0);
  });
});

describe('unresolved route-shaped calls', () => {
  it('reports an unresolved receiver at its source location even without a proven factory', async () => {
    const model = await scan(`const app = createApplication();\napp.get('/unknown', handler);`);
    expect(model.endpoints).toHaveLength(0);
    expect(model.diagnostics.some(d => d.code === 'MT-R005' && d.line === 2)).toBe(true);
  });
});
