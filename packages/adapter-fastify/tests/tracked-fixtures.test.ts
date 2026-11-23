import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

const root = path.resolve(__dirname, '../../../fixtures/fastify');
const oracleRoot = path.resolve(__dirname, '../../oracle-fixtures/node_modules/.cache');
await mkdir(oracleRoot, {recursive:true});
const cases = (await readdir(root, {withFileTypes:true})).filter(d => d.isDirectory()).map(d => d.name).sort();
const supported = new Set(['GET','POST','PUT','PATCH','DELETE','OPTIONS','HEAD']);
function normalize<T>(value:T, fixture: string): T {
  const display = path.relative(process.cwd(),fixture).split(path.sep).join('/') || '.';
  return JSON.parse(JSON.stringify(value).split(display).join('<fixture>')) as T;
}

describe('tracked Fastify fixture goldens and framework oracle', () => {
  it('has at least 30 independent cases', () => { expect(cases.length).toBeGreaterThanOrEqual(30); });
  it.each(cases)('%s matches its golden and the real framework route table', async name => {
    const fixture = path.join(root,name);
    const adapter = new FastifyAdapter();
    const model = await adapter.scan(fixture);
    const expected = JSON.parse(await readFile(path.join(fixture,'expected.json'),'utf8'));
    expect(normalize(model,fixture)).toStrictEqual(expected);
    expect(await adapter.scan(fixture)).toStrictEqual(model);
    const temp = await mkdtemp(path.join(oracleRoot,'.fastify-oracle-'));
    try {
      await cp(fixture,temp,{recursive:true});
      if (name === 'canary') {
        const source = await readFile(path.join(temp,'app.js'),'utf8');
        await writeFile(path.join(temp,'app.js'), source.replace("writeFileSync(new URL('./EXECUTED.marker', import.meta.url), 'scanner executed fixture');", ''));
      }
      const fixtureApp = await import(pathToFileURL(path.join(temp,'app.js')).href);
      try {
        await fixtureApp.app.ready();
        const actual = fixtureApp.observed.flatMap((route: {method:string|string[];path:string}) => (Array.isArray(route.method) ? route.method : [route.method]).map(method => `${method} ${route.path}`)).sort();
        const represented = actual.filter((route: string) => supported.has(route.split(' ')[0]!));
        const extracted = model.endpoints.map(endpoint => `${endpoint.method} ${endpoint.path}`).sort();
        if (name === 'dynamic-path') {
          expect(actual).toContain('GET /dynamic');
          expect(model.endpoints.every(endpoint => endpoint.confidence === 'uncertain')).toBe(true);
          expect(model.diagnostics.some(d => d.code === 'MT-R003')).toBe(true);
        } else {
          expect(extracted).toEqual(represented);
        }
        if (actual.length !== represented.length) expect(model.diagnostics.some(d => d.code === 'MT-R005')).toBe(true);
      } finally { await fixtureApp.app.close(); }
    } finally { await rm(temp,{recursive:true,force:true}); }
  });
  it('detects a route mutation when compared with the original route table', async () => {
    const fixture = path.join(root,'get');
    const temp = await mkdtemp(path.join(oracleRoot,'.fastify-mutation-'));
    try {
      await cp(fixture,temp,{recursive:true});
      const appFile = path.join(temp,'app.js');
      const fixtureApp = await import(pathToFileURL(appFile).href);
      try {
        await fixtureApp.app.ready();
        const original = fixtureApp.observed.map((route:{method:string;path:string}) => `${route.method} ${route.path}`).sort();
        await writeFile(appFile,(await readFile(appFile,'utf8')).replace("'/get'", "'/mutated'"));
        const changed = (await new FastifyAdapter().scan(temp)).endpoints.map(e=>`${e.method} ${e.path}`).sort();
        expect(changed).not.toEqual(original);
      } finally { await fixtureApp.app.close(); }
    } finally { await rm(temp,{recursive:true,force:true}); }
  });
});
