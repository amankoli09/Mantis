import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });

describe('imported Fastify plugins', () => {
  it.each([
    ['condition', "if (enabled) api.register(child, { prefix: '/v1' });"],
    ['loop', "for (const item of items) api.register(child, { prefix: '/v1' });"],
  ])('marks nested imported plugin routes uncertain for %s registration', async (_kind, registration) => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify'; import parent from './parent'; const app = Fastify(); app.register(parent, { prefix: '/api' });");
    await writeFile(path.join(root, 'parent.ts'), `import child from './child'; export default async function parent(api) { ${registration} }`);
    await writeFile(path.join(root, 'child.ts'), "export default async function child(api) { api.get('/users', () => {}); }");
    const model = await new FastifyAdapter().scan(root);
    const route = model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path === '/api/v1/users');
    expect(route?.confidence).toBe('uncertain');
    expect(route?.confidenceReason).toBe('MT-R005');
    expect(model.diagnostics.some(diagnostic => diagnostic.code === 'MT-R005' && diagnostic.file?.endsWith('parent.ts'))).toBe(true);
  });
  it('does not treat a type-only Fastify factory as runtime evidence', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), "import type Fastify from 'fastify'; import users from './users'; const app = Fastify(); app.register(users, { prefix: '/api' });");
    await writeFile(path.join(root, 'users.ts'), "export default async function users(api) { api.get('/users', () => {}); }");
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.some(endpoint => endpoint.path === '/api/users')).toBe(false);
  });
  it('does not treat a type-only fastify-plugin import as a runtime wrapper', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5', 'fastify-plugin': '^6' } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify'; import users from './users'; const app = Fastify(); app.register(users, { prefix: '/api' });");
    await writeFile(path.join(root, 'users.ts'), "import type fp from 'fastify-plugin'; export default fp(async function users(api) { api.get('/users', () => {}); });");
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.some(endpoint => endpoint.path === '/users')).toBe(false);
    expect(model.diagnostics.some(diagnostic => diagnostic.message.includes('plugin registration'))).toBe(true);
  });
  it('marks a nested imported route uncertain when its prefix is dynamic', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify'; import parent from './parent'; const app = Fastify(); app.register(parent, { prefix: '/api' });");
    await writeFile(path.join(root, 'parent.ts'), "import child from './child'; export default async function parent(api) { api.register(child, { prefix: process.env.VERSION }); }");
    await writeFile(path.join(root, 'child.ts'), "export default async function child(api) { api.get('/users', () => {}); }");
    const model = await new FastifyAdapter().scan(root);
    const route = model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path.endsWith('/users'));
    expect(route?.confidence).toBe('uncertain');
    expect(route?.confidenceReason).toBe('MT-R003');
    expect(model.diagnostics.some(diagnostic => diagnostic.code === 'MT-R003' && diagnostic.file?.endsWith('parent.ts'))).toBe(true);
  });
  it.each([
    ['condition', "if (enabled) app.register(users, { prefix: '/api' });"],
    ['loop', "for (const item of items) app.register(users, { prefix: '/api' });"],
  ])('marks imported plugin routes uncertain for %s registration', async (_kind, registration) => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), `import Fastify from 'fastify'; import users from './users'; const app = Fastify(); ${registration}`);
    await writeFile(path.join(root, 'users.ts'), "export default async function users(api) { api.get('/users', () => {}); }");
    const model = await new FastifyAdapter().scan(root);
    const route = model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path === '/api/users');
    expect(route?.confidence).toBe('uncertain');
    expect(route?.confidenceReason).toBe('MT-R005');
    expect(model.diagnostics.some(diagnostic => diagnostic.code === 'MT-R005' && diagnostic.file?.endsWith('app.ts'))).toBe(true);
  });
  it('marks a route under a dynamic imported-plugin prefix uncertain', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify'; import users from './users'; const app = Fastify(); app.register(users, { prefix: process.env.PREFIX });");
    await writeFile(path.join(root, 'users.ts'), "export default async function users(api) { api.get('/users', () => {}); }");
    const model = await new FastifyAdapter().scan(root);
    const route = model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path.endsWith('/users'));
    expect(route?.confidence).toBe('uncertain');
    expect(route?.confidenceReason).toBe('MT-R003');
    expect(model.diagnostics.some(diagnostic => diagnostic.code === 'MT-R003' && diagnostic.file?.endsWith('app.ts'))).toBe(true);
  });
  it.each([
    ['named ESM parent', "import { parent } from './parent';", "import child from './child'; export async function parent(api) { api.register(child, { prefix: '/v1' }); }"],
    ['CommonJS parent', "const parent = require('./parent');", "const child = require('./child'); module.exports = async function parent(api) { api.register(child, { prefix: '/v1' }); };"],
  ])('resolves nested registrations from a %s', async (_kind, importParent, parentSource) => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), `import Fastify from 'fastify'; ${importParent} const app = Fastify(); app.register(parent, { prefix: '/api' });`);
    await writeFile(path.join(root, 'parent.ts'), parentSource);
    await writeFile(path.join(root, 'child.ts'), "export default async function child(api) { api.get('/users', () => {}); }");
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path === '/api/v1/users')?.confidence).toBe('confirmed');
  });
  it.each([['.js', '.ts'], ['.mjs', '.mts'], ['.cjs', '.cts']])('resolves %s imports to TypeScript %s siblings', async (importExt, sourceExt) => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), `import Fastify from 'fastify'; import users from './users${importExt}'; const app = Fastify(); app.register(users, { prefix: '/api' });`);
    await writeFile(path.join(root, `users${sourceExt}`), "export default async function users(api) { api.get('/users', () => {}); }");
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path === '/api/users')?.confidence).toBe('confirmed');
  });
  it.each([
    ['default wrapper', '', '/users'],
    ['encapsulated wrapper', ', { encapsulate: true }', '/api/users'],
  ])('honors prefix semantics of a %s', async (_name, wrapperOptions, expectedPath) => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5', 'fastify-plugin': '^6' } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify'; import users from './users'; const app = Fastify(); app.register(users, { prefix: '/api' });");
    await writeFile(path.join(root, 'users.ts'), `import fp from 'fastify-plugin'; export default fp(async function users(api) { api.get('/users', () => {}); }${wrapperOptions});`);
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path === expectedPath)?.confidence).toBe('confirmed');
  });
  it('composes nested imported plugin prefixes and mount evidence', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify'; import parent from './parent'; const app = Fastify(); app.register(parent, { prefix: '/api' });");
    await writeFile(path.join(root, 'parent.ts'), "import child from './child'; export default async function parent(api) { api.register(child, { prefix: '/v1' }); }");
    await writeFile(path.join(root, 'child.ts'), "export default async function child(api) { api.get('/users', () => {}); }");
    const model = await new FastifyAdapter().scan(root);
    const route = model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path === '/api/v1/users');
    expect(route?.confidence).toBe('confirmed');
    expect(route?.mountChain?.map(mount => path.basename(mount.filePath))).toEqual(['app.ts', 'parent.ts']);
  });

  it('composes three imported registration levels', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify'; import first from './first'; const app = Fastify(); app.register(first, { prefix: '/api' });");
    await writeFile(path.join(root, 'first.ts'), "import second from './second'; export default async function first(api) { api.register(second, { prefix: '/v1' }); }");
    await writeFile(path.join(root, 'second.ts'), "import third from './third'; export default async function second(api) { api.register(third, { prefix: '/admin' }); }");
    await writeFile(path.join(root, 'third.ts'), "export default async function third(api) { api.get('/users', () => {}); }");
    const model = await new FastifyAdapter().scan(root);
    const route = model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path === '/api/v1/admin/users');
    expect(route?.confidence).toBe('confirmed');
    expect(route?.mountChain?.map(mount => path.basename(mount.filePath))).toEqual(['app.ts', 'first.ts', 'second.ts']);
  });

  it('does not confirm descendants of an ambiguously registered parent', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify'; import parent from './parent'; const app = Fastify(); app.register(parent, { prefix: '/a' }); app.register(parent, { prefix: '/b' });");
    await writeFile(path.join(root, 'parent.ts'), "import child from './child'; export default async function parent(api) { api.register(child, { prefix: '/v1' }); }");
    await writeFile(path.join(root, 'child.ts'), "export default async function child(api) { api.get('/users', () => {}); }");
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.filter(endpoint => endpoint.path.endsWith('/users'))).toHaveLength(0);
    expect(model.diagnostics.some(diagnostic => diagnostic.message.includes('plugin registration'))).toBe(true);
  });
  it('resolves a TypeScript paths alias to a plugin within the project', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await mkdir(path.join(root, 'plugins'));
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@plugins/*': ['plugins/*'] } } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify'; import users from '@plugins/users'; const app = Fastify(); app.register(users, { prefix: '/api' });");
    await writeFile(path.join(root, 'plugins', 'users.ts'), "export default async function users(api) { api.get('/users', () => {}); }");
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path === '/api/users')?.confidence).toBe('confirmed');
  });
  it.each([
    ['named ESM', "import { users } from './users';", "export async function users(api) { api.get('/users', () => {}); }"],
    ['named ESM const', "import { users } from './users';", "export const users = async (api) => { api.get('/users', () => {}); };"],
    ['default CommonJS', "const users = require('./users');", "module.exports = async function users(api) { api.get('/users', () => {}); };"],
  ])('resolves %s plugin registration', async (_kind, importSource, pluginSource) => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), `import Fastify from 'fastify';\n${importSource}\nconst app = Fastify();\napp.register(users, { prefix: '/api' });\n`);
    await writeFile(path.join(root, 'users.ts'), pluginSource);
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path === '/api/users')?.confidence).toBe('confirmed');
  });

  it('resolves a plugin registered on a CommonJS Fastify factory instance', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.js'), "const Fastify = require('fastify'); const users = require('./users'); const app = Fastify(); app.register(users, { prefix: '/api' });");
    await writeFile(path.join(root, 'users.js'), "module.exports = async function users(api) { api.get('/users', () => {}); };");
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path === '/api/users')?.confidence).toBe('confirmed');
  });

  it('follows a named re-export barrel to its plugin declaration', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify'; import { users } from './barrel'; const app = Fastify(); app.register(users, { prefix: '/api' });");
    await writeFile(path.join(root, 'barrel.ts'), "export { default as users } from './users';");
    await writeFile(path.join(root, 'users.ts'), "export default async function users(api) { api.get('/users', () => {}); }");
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path === '/api/users')?.confidence).toBe('confirmed');
  });

  it('terminates on cyclic re-exports and reports unresolved registration', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify'; import { users } from './a'; const app = Fastify(); app.register(users, { prefix: '/api' });");
    await writeFile(path.join(root, 'a.ts'), "export { users } from './b';");
    await writeFile(path.join(root, 'b.ts'), "export { users } from './a';");
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints).toHaveLength(0);
    expect(model.diagnostics.some(diagnostic => diagnostic.message.includes('plugin registration'))).toBe(true);
  });

  it('extracts an imported plugin registered under two static prefixes', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify'; import users from './users'; const app = Fastify(); app.register(users, { prefix: '/a' }); app.register(users, { prefix: '/b' });");
    await writeFile(path.join(root, 'users.ts'), "export default async function users(api) { api.get('/users', () => {}); }");
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.filter(endpoint => endpoint.method === 'GET').map(endpoint => endpoint.path)).toEqual(['/a/users', '/b/users']);
    expect(new Set(model.endpoints.map(endpoint => endpoint.id)).size).toBe(model.endpoints.length);
  });

  it('does not confirm a conditional CommonJS export', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify'; const users = require('./users'); const app = Fastify(); app.register(users, { prefix: '/api' });");
    await writeFile(path.join(root, 'users.ts'), "if (flag) module.exports = async function users(api) { api.get('/users', () => {}); };");
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.some(endpoint => endpoint.path === '/api/users')).toBe(false);
    expect(model.diagnostics.some(diagnostic => diagnostic.message.includes('plugin registration'))).toBe(true);
  });

  it('does not resolve a CommonJS import used before initialization', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify'; const app = Fastify(); app.register(users, { prefix: '/api' }); const users = require('./users');");
    await writeFile(path.join(root, 'users.ts'), "module.exports = async function users(api) { api.get('/users', () => {}); };");
    const model = await new FastifyAdapter().scan(root);
    expect(model.endpoints.some(endpoint => endpoint.path === '/api/users')).toBe(false);
    expect(model.diagnostics.some(diagnostic => diagnostic.message.includes('plugin registration'))).toBe(true);
  });

  it('resolves a statically imported default plugin and its mount chain', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-imported-plugin-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { fastify: '^5' } }));
    await writeFile(path.join(root, 'app.ts'), "import Fastify from 'fastify';\nimport users from './users';\nconst app = Fastify();\napp.register(users, { prefix: '/api' });\n");
    await writeFile(path.join(root, 'users.ts'), "export default async function users(api) { api.get('/users', () => {}); }\n");
    const adapter = new FastifyAdapter();
    const model = await adapter.scan(root);
    expect(await adapter.scan(root)).toEqual(model);
    const route = model.endpoints.find(endpoint => endpoint.method === 'GET' && endpoint.path === '/api/users');
    expect(route?.confidence).toBe('confirmed');
    expect(route?.provenance.filePath).toMatch(/users\.ts$/);
    expect(route?.mountChain?.[0]?.filePath).toMatch(/app\.ts$/);
    expect(route?.mountChain?.[0]?.line).toBe(4);
  });
});
