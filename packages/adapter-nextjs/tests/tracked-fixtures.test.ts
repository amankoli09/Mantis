import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NextjsAdapter } from '../src/index.js';
const root=path.resolve(import.meta.dirname,'../../../fixtures/nextjs/generated');
const repositoryRoot = path.resolve(import.meta.dirname, '../../..');
const cases=(await readdir(root,{withFileTypes:true})).filter(x=>x.isDirectory()).map(x=>x.name).sort();
describe('generated Next.js fixture goldens', () => {
  it('has 30 fixtures', () => expect(cases).toHaveLength(30));
  it.each(cases)('%s matches its strict golden', async name => {
    const fixture = path.join(root, name);
    const model = await new NextjsAdapter().scan(fixture);
    const display = path.relative(repositoryRoot, fixture).split(path.sep).join('/');
    const actual = JSON.parse(JSON.stringify(model).split(display).join('<fixture>'));
    const expected = JSON.parse(await readFile(path.join(fixture, 'expected.json'), 'utf8'));
    expect(actual).toStrictEqual(expected);
  });
});
