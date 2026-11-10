import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
import console from 'node:console';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import fp from 'fastify-plugin';
import autoload from '@fastify/autoload';
import jwt from '@fastify/jwt';
import auth from '@fastify/auth';
import basicAuth from '@fastify/basic-auth';
import bearerAuth from '@fastify/bearer-auth';
import { Type } from '@sinclair/typebox';
import { z } from 'zod';
import { validatorCompiler, serializerCompiler } from 'fastify-type-provider-zod';

// Execute trusted synthetic fixtures only. No listen() and no user applications.
const test = (name, run) => nodeTest(name, { timeout: 5000 }, run);
async function appTest(options, run) {
  const app = Fastify({ pluginTimeout: 1000, ...options });
  try { await run(app); } finally { await app.close(); }
}
const ok = async () => ({ ok: true });
const status = async (app, url, method = 'GET', extra = {}) => (await app.inject({ method, url, ...extra })).statusCode;

test('shorthand, route objects, method arrays and all register callable routes', async () => appTest({}, async app => {
  app.get('/short', {}, ok);
  app.route({ method: ['GET', 'POST'], url: '/array', handler: ok });
  app.all('/all', ok);
  for (const [url, methods] of [['/short', ['GET']], ['/array', ['GET', 'POST']], ['/all', ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']]]) {
    for (const method of methods) assert.equal(await status(app, url, method), 200, `${method} ${url}`);
  }
}));

test('GET automatically creates HEAD; global and route-level opt-out work', async () => {
  await appTest({}, async app => {
    const routes = [];
    app.addHook('onRoute', route => routes.push(`${route.method} ${route.url}`));
    app.get('/auto', ok);
    app.get('/off', { exposeHeadRoute: false }, ok);
    assert.equal(await status(app, '/auto', 'HEAD'), 200);
    assert.equal(await status(app, '/off', 'HEAD'), 404);
    assert.ok(routes.includes('HEAD /auto'));
    assert.ok(!routes.includes('HEAD /off'));
    assert.ok(app.printRoutes({ commonPrefix: false }).includes('auto'));
  });
  await appTest({ exposeHeadRoutes: false }, async app => {
    app.get('/off', ok);
    assert.equal(await status(app, '/off', 'HEAD'), 404);
  });
});

test('default routing is case-sensitive and trailing-slash-sensitive', async () => appTest({}, async app => {
  app.get('/Case', ok);
  assert.equal(await status(app, '/Case'), 200);
  assert.equal(await status(app, '/case'), 404);
  assert.equal(await status(app, '/Case/'), 404);
}));

test('routerOptions control case and trailing-slash matching', async () => appTest({ routerOptions: { ignoreTrailingSlash: true, caseSensitive: false } }, async app => {
  app.get('/Case', ok);
  assert.equal(await status(app, '/case/'), 200);
}));

test('parametric, regex and wildcard paths preserve distinct matching semantics', async () => appTest({}, async app => {
  app.get('/users/:id', async req => req.params);
  app.get('/numbers/:id(^\\d+)', ok);
  app.get('/files/*', ok);
  assert.equal((await app.inject('/users/abc')).json().id, 'abc');
  assert.equal(await status(app, '/numbers/123'), 200);
  assert.equal(await status(app, '/numbers/abc'), 404);
  assert.equal(await status(app, '/files/a/b'), 200);
}));

test('nested plugin prefixes compose and prefixTrailingSlash controls root aliases', async () => {
  await appTest({}, async app => {
    app.register(async parent => { parent.register(async child => { child.get('/items', ok); }, { prefix: '/v1' }); }, { prefix: '/api' });
    assert.equal(await status(app, '/api/v1/items'), 200);
    assert.equal(await status(app, '/items'), 404);
  });
  for (const [mode, bare, slash] of [['both', 200, 200], ['slash', 404, 200], ['no-slash', 200, 404]]) {
    await appTest({}, async app => {
      app.register(async child => { child.get('/', { prefixTrailingSlash: mode }, ok); }, { prefix: '/api' });
      assert.equal(await status(app, '/api'), bare, mode);
      assert.equal(await status(app, '/api/'), slash, mode);
    });
  }
});

test('fastify-plugin breaks encapsulation and ignores register prefix by default', async () => appTest({}, async app => {
  app.register(fp(async child => { child.decorate('shared', true); child.get('/plain', ok); }), { prefix: '/ignored' });
  await app.ready();
  assert.equal(app.shared, true);
  assert.equal(await status(app, '/plain'), 200);
  assert.equal(await status(app, '/ignored/plain'), 404);
}));

test('autoload directory prefixes and external plugin files are observable', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mantis-fastify-autoload-'));
  try {
    await mkdir(path.join(dir, 'users'));
    await writeFile(path.join(dir, 'users/index.cjs'), "module.exports = async function(app) { app.get('/list', async () => ({ok:true})) }\n");
    await appTest({}, async app => {
      app.register(autoload, { dir });
      assert.equal(await status(app, '/users/list'), 200);
      assert.equal(await status(app, '/list'), 404);
    });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('hook order, route hooks, decorators and sibling encapsulation', async () => appTest({}, async app => {
  const seen = [];
  app.register(async secured => {
    secured.decorate('authenticate', async () => { seen.push('auth'); });
    secured.addHook('onRequest', async () => { seen.push('onRequest'); });
    secured.addHook('preValidation', async () => { seen.push('preValidation'); });
    secured.addHook('preHandler', async () => { seen.push('preHandler'); });
    secured.get('/secure', { preHandler: secured.authenticate }, ok);
  });
  app.register(async sibling => { sibling.get('/sibling', ok); });
  assert.equal(await status(app, '/secure'), 200);
  assert.deepEqual(seen, ['onRequest', 'preValidation', 'preHandler', 'auth']);
  seen.length = 0;
  assert.equal(await status(app, '/sibling'), 200);
  assert.deepEqual(seen, []);
}));

test('JSON Schema validates inputs and response serialization excludes extra fields', async () => appTest({}, async app => {
  const object = properties => ({ type: 'object', properties, required: Object.keys(properties) });
  app.post('/schema/:id', { schema: { params: object({ id: { type: 'string' } }), querystring: object({ q: { type: 'string' } }), headers: object({ 'x-test': { type: 'string' } }), body: object({ name: { type: 'string' } }), response: { 200: object({ ok: { type: 'boolean' } }) } } }, async () => ({ ok: true, secret: 'synthetic-only' }));
  assert.equal(await status(app, '/schema/1?q=yes', 'POST', { payload: {} }), 400);
  const res = await app.inject({ method: 'POST', url: '/schema/1?q=yes', headers: { 'x-test': 'yes' }, payload: { name: 'test' } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true });
}));

test('TypeBox JSON Schema and Zod compilers validate their own schema forms', async () => {
  await appTest({}, async app => {
    app.post('/typebox', { schema: { body: Type.Object({ name: Type.String() }) } }, ok);
    assert.equal(await status(app, '/typebox', 'POST', { payload: {} }), 400);
    assert.equal(await status(app, '/typebox', 'POST', { payload: { name: 'a' } }), 200);
  });
  await appTest({}, async app => {
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    app.post('/zod', { schema: { body: z.object({ name: z.string() }) } }, ok);
    assert.equal(await status(app, '/zod', 'POST', { payload: {} }), 400);
    assert.equal(await status(app, '/zod', 'POST', { payload: { name: 'a' } }), 200);
  });
});

test('installed auth plugins register; JWT route hook actually rejects missing token', async () => {
  await appTest({}, async app => {
    app.register(jwt, { secret: 'synthetic-research-secret-not-a-real-credential' });
    app.register(auth);
    app.register(basicAuth, { validate: async () => {} });
    app.register(bearerAuth, { keys: new Set(['synthetic-token']), addHook: false });
    await app.ready();
    assert.equal(typeof app.auth, 'function');
    assert.equal(typeof app.basicAuth, 'function');
    assert.equal(typeof app.verifyBearerAuth, 'function');
  });
  await appTest({}, async app => {
    app.register(jwt, { secret: 'synthetic-research-secret-not-a-real-credential' });
    app.get('/jwt', { onRequest: async req => { await req.jwtVerify(); } }, ok);
    assert.equal(await status(app, '/jwt'), 401);
  });
});

test('conditional and loop registration change the actual route set', async () => appTest({}, async app => {
  const enabled = false;
  if (enabled) app.get('/conditional', ok);
  for (const name of ['a', 'b']) app.get(`/loop/${name}`, ok);
  assert.equal(await status(app, '/conditional'), 404);
  assert.equal(await status(app, '/loop/a'), 200);
  assert.equal(await status(app, '/loop/b'), 200);
}));

test('all expands the installed supported method set including TRACE', async () => appTest({}, async app => {
  const registered = new Set();
  app.addHook('onRoute', route => {
    for (const method of Array.isArray(route.method) ? route.method : [route.method]) registered.add(method);
  });
  app.all('/methods', ok);
  await app.ready();
  assert.deepEqual([...registered].sort(), [...app.supportedMethods].sort());
  assert.ok(registered.has('TRACE'));
  assert.equal(await status(app, '/methods', 'TRACE'), 200);
  console.log('Fastify supported methods:', [...app.supportedMethods].sort().join(', '));
}));

test('an explicitly declared HEAD handler overrides generated behavior', async () => appTest({}, async app => {
  app.head('/explicit', async (_req, reply) => reply.header('x-handler', 'explicit').send());
  app.get('/explicit', async (_req, reply) => reply.header('x-handler', 'get').send({ ok: true }));
  const response = await app.inject({ method: 'HEAD', url: '/explicit' });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['x-handler'], 'explicit');
}));

test('fastify-plugin encapsulate true restores prefix and decoration isolation', async () => appTest({}, async app => {
  app.register(fp(async child => { child.decorate('privateValue', true); child.get('/inside', ok); }, { encapsulate: true }), { prefix: '/api' });
  await app.ready();
  assert.equal(app.privateValue, undefined);
  assert.equal(await status(app, '/api/inside'), 200);
  assert.equal(await status(app, '/inside'), 404);
}));
