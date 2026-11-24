import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HonoAdapter } from '../src/index.js';

async function scan(source: string) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mantis-hono-'));
  try {
    await writeFile(path.join(root, 'package.json'), JSON.stringify({name:'hono-fixture',dependencies:{hono:'^4'}}));
    await writeFile(path.join(root, 'app.ts'), source);
    return await new HonoAdapter().scan(root);
  } finally { await rm(root,{recursive:true,force:true}); }
}
describe('Hono static routes', () => {
  it('extracts shorthand, chained, on arrays, params, and inferred request inputs', async () => {
    const model = await scan(`import { Hono } from 'hono'; const app = new Hono().basePath('/api'); app.get('/users/:id?', async c => { await c.req.json(); return c.json(c.req.query('q')); }).post('/users', c => c.text('ok')); app.on(['PUT','PATCH'], ['/items','/things'], c => c.json(c.req.param()));`);
    expect(model.endpoints.map(e => `${e.method} ${e.path}`).sort()).toEqual(['GET /api/users/:id?','PATCH /api/items','PATCH /api/things','POST /api/users','PUT /api/items','PUT /api/things']);
    expect(model.endpoints.find(e=>e.path === '/api/users/:id?')?.params).toEqual(expect.arrayContaining([expect.objectContaining({name:'id',in:'path'}),expect.objectContaining({name:'q',in:'query'})]));
  });
  it('marks dynamic paths and foreign mounts uncertain rather than inventing routes', async () => {
    const model = await scan(`import { Hono } from 'hono'; const app = new Hono(); if (enabled) app.get(path, c=>c.text('x')); app.mount('/foreign', handler);`);
    expect(model.endpoints.some(e=>e.confidence === 'uncertain')).toBe(true);
    expect(model.diagnostics.some(d=>d.code === 'MT-R003')).toBe(true);
  });
  it('composes a statically registered sub-app prefix and keeps its mount chain', async () => {
    const model = await scan(`import { Hono } from 'hono'; const app=new Hono(); const users=new Hono(); app.route('/api', users); users.get('/users', c=>c.json({}));`);
    const route = model.endpoints.find(e => e.path === '/api/users');
    expect(route?.method).toBe('GET');
    expect(route?.mountChain).toEqual([expect.objectContaining({line:1})]);
  });
  it('follows a statically imported default sub-app', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'mantis-hono-import-'));
    try {
      await writeFile(path.join(root, 'package.json'), JSON.stringify({dependencies:{hono:'^4'}}));
      await writeFile(path.join(root, 'users.ts'), "import { Hono } from 'hono'; const users=new Hono(); users.get('/users', c=>c.json({})); export default users;");
      await writeFile(path.join(root, 'app.ts'), "import { Hono } from 'hono'; import users from './users'; const app=new Hono(); app.route('/api', users);");
      expect((await new HonoAdapter().scan(root)).endpoints).toContainEqual(expect.objectContaining({method:'GET',path:'/api/users'}));
    } finally { await rm(root,{recursive:true,force:true}); }
  });
  it('follows a named factory-created sub-app across files', async () => {
    const fixture = path.resolve(__dirname, '../../../fixtures/hono/factory-cross-file');
    const model = await new HonoAdapter().scan(fixture);
    expect(model.endpoints).toEqual(expect.arrayContaining([
      expect.objectContaining({method:'GET',path:'/api/v1/users/:id'}),
      expect.objectContaining({method:'GET',path:'/api/v1/health'}),
    ]));
  });
  it('composes chained prefixes with provenance and marks computed prefixes uncertain', async () => {
    const fixture = path.resolve(__dirname, '../../../fixtures/hono/prefix-provenance');
    const model = await new HonoAdapter().scan(fixture);
    expect(model.endpoints).toEqual(expect.arrayContaining([
      expect.objectContaining({method:'GET',path:'/api/v2/team/users/private/profile',confidence:'confirmed',mountChain:expect.arrayContaining([expect.objectContaining({line:3}),expect.objectContaining({line:5}),expect.objectContaining({line:6})])}),
      expect.objectContaining({method:'GET',path:'/status',confidence:'uncertain',confidenceReason:'MT-R003'}),
    ]));
  });
  it('records named and aggregate Hono request reads at their actual locations', async () => {
    const fixture = path.resolve(__dirname, '../../../fixtures/hono/request-inputs');
    const endpoint = (await new HonoAdapter().scan(fixture)).endpoints[0]!;
    expect(endpoint.params).toEqual(expect.arrayContaining([
      expect.objectContaining({name:'param',in:'path'}), expect.objectContaining({name:'query',in:'query'}),
      expect.objectContaining({name:'queries',in:'query'}), expect.objectContaining({name:'header',in:'header'}),
      expect.objectContaining({name:'param',in:'path',provenance:expect.objectContaining({line:5})}),
      expect.objectContaining({name:'query',in:'query',provenance:expect.objectContaining({line:5})}),
      expect.objectContaining({name:'header',in:'header',provenance:expect.objectContaining({line:6})}),
    ]));
  });
  it('records Hono validator middleware input locations', async () => {
    const fixture = path.resolve(__dirname, '../../../fixtures/hono/validators');
    const endpoint = (await new HonoAdapter().scan(fixture)).endpoints[0]!;
    expect(endpoint.params).toEqual(expect.arrayContaining([
      expect.objectContaining({name:'json',in:'body'}), expect.objectContaining({name:'query',in:'query'}),
      expect.objectContaining({name:'param',in:'path'}), expect.objectContaining({name:'header',in:'header'}),
    ]));
  });
  it('retains declared c.req.json generic body types', async () => {
    const fixture = path.resolve(__dirname, '../../../fixtures/hono/typed-json');
    const endpoint = (await new HonoAdapter().scan(fixture)).endpoints[0]!;
    expect(endpoint.params).toEqual(expect.arrayContaining([expect.objectContaining({name:'json',in:'body',type:'CreateUser'})]));
  });
  it('applies only earlier matching Hono middleware, including scoped sub-app middleware', async () => {
    const fixture = path.resolve(__dirname, '../../../fixtures/hono/auth-scope');
    const endpoints = (await new HonoAdapter().scan(fixture)).endpoints;
    expect(endpoints.find(e => e.path === '/public')).toMatchObject({auth:{type:'bearer',evidence:{signal:'jwt'}}});
    expect(endpoints.find(e => e.path === '/tokens/:id')).toMatchObject({auth:{type:'bearer',evidence:{signal:'jwt'}},middleware:[{name:'jwt'},{name:'bearerAuth'}]});
    expect(endpoints.find(e => e.path === '/late')).toMatchObject({middleware:[{name:'jwt'}]});
    expect(endpoints.find(e => e.path === '/admin/reports/daily')).toMatchObject({auth:{type:'bearer',evidence:{signal:'jwt'}},middleware:[{name:'jwt'},{name:'bearerAuth'}]});
  });
  it('classifies built-in and custom rejecting Hono auth middleware', async () => {
    const fixture = path.resolve(__dirname, '../../../fixtures/hono/auth-providers');
    const endpoints = (await new HonoAdapter().scan(fixture)).endpoints;
    expect(endpoints.find(e => e.path === '/jwk/me')?.auth.type).toBe('bearer');
    expect(endpoints.find(e => e.path === '/basic/me')?.auth.type).toBe('custom');
    expect(endpoints.find(e => e.path === '/bearer/me')?.auth.type).toBe('bearer');
    expect(endpoints.find(e => e.path === '/custom/me')).toMatchObject({auth:{type:'custom',evidence:{signal:'http:401'}}});
  });
  it('keeps dynamic middleware scope uncertain and does not invent auth exemptions', async () => {
    const fixture = path.resolve(__dirname, '../../../fixtures/hono/auth-exemptions');
    const model = await new HonoAdapter().scan(fixture);
    expect(model.endpoints.find(e => e.path === '/private/me')?.auth.type).toBe('bearer');
    expect(model.endpoints.find(e => e.path === '/health')?.auth.type).toBe('unknown');
    expect(model.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({code:'MT-R003'})]));
  });
  it('refines Hono handler effects from outbound, filesystem, database, queue, and email calls', async () => {
    const fixture = path.resolve(__dirname, '../../../fixtures/hono/effects');
    const endpoints = (await new HonoAdapter().scan(fixture)).endpoints;
    expect(endpoints.find(e => e.path === '/sync')).toMatchObject({effect:'write',effectEvidence:{signal:'fetch:POST'}});
    expect(endpoints.find(e => e.path === '/files')).toMatchObject({effect:'write',effectEvidence:{signal:'fs:writeFile'}});
    expect(endpoints.find(e => e.path === '/db')).toMatchObject({effect:'write',effectEvidence:{signal:'db:create'}});
    expect(endpoints.find(e => e.path === '/records/:id')).toMatchObject({effect:'destructive',effectEvidence:{signal:'fs:unlink'}});
    expect(endpoints.find(e => e.path === '/jobs')).toMatchObject({effect:'write',effectEvidence:{signal:'queue:add'}});
    expect(endpoints.find(e => e.path === '/mail')).toMatchObject({effect:'write',effectEvidence:{signal:'email:sendMail'}});
  });
});
