import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FastifyAdapter } from '../src/index.js';

const cases = [
  ['F01 shorthand', "app.get('/health', () => {});"],
  ['F02 route object', "app.route({ method: ['GET', 'POST'], url: '/items', handler });"],
  ['F03 all', "app.all('/all', handler);"],
  ['F04 parameter', "app.get('/users/:id', handler);"],
  ['F05 regex', "app.get('/numbers/:id(\\\\d+)', handler);"],
  ['F06 wildcard', "app.get('/files/*', handler);"],
  ['F07 explicit HEAD', "app.head('/head', handler); app.get('/head', handler);"],
  ['F08 HEAD opt-out', "app.get('/private', { exposeHeadRoute: false }, handler);"],
] as const;

describe('Fastify fixture goldens', () => {
  it.each(cases.flatMap(([name, source]) => ['js', 'ts'].map(extension => [name, source, extension] as const)))('%s (%s, %s)', async (_name, source, extension) => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-golden-'));
    try {
      await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'fastify-fixture', dependencies: { fastify: '^5' } }));
      await writeFile(path.join(root, `app.${extension}`), `import Fastify from 'fastify';\nconst app = Fastify();\nfunction handler() {}\n${source}\n`);
      const adapter = new FastifyAdapter();
      const model = await adapter.scan(root);
      expect(await adapter.scan(root)).toEqual(model);
      const displayRoot = path.relative(process.cwd(), root).split(path.sep).join('/') || '.';
      expect(JSON.parse(JSON.stringify(model).split(displayRoot).join('<fixture>'))).toMatchSnapshot();
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});
