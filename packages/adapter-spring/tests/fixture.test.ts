import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SpringAdapter } from '../src/index.js';

describe('Spring fixture goldens', () => {
  it('routes matches its scanner-generated strict golden', async () => {
    const fixture = path.resolve(__dirname, '../../../fixtures/spring/routes');
    const model = await new SpringAdapter().scan(fixture);
    const relative = path.relative(process.cwd(), fixture).split(path.sep).join('/');
    const normalized = JSON.parse(JSON.stringify(model).split(relative).join('<fixture>').split(fixture.split(path.sep).join('/')).join('<fixture>'));
    expect(normalized).toStrictEqual(JSON.parse(await readFile(path.join(fixture, 'expected.json'), 'utf8')));
  });
});
