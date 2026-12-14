import { readdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SpringAdapter } from '../src/index.js';

describe('Spring fixture goldens', () => {
  it('detects Maven and Gradle Spring applications', async () => {
    const adapter = new SpringAdapter();
    await expect(adapter.detect(path.resolve(__dirname, '../../../fixtures/spring/detection-maven'))).resolves.toBe(true);
    await expect(adapter.detect(path.resolve(__dirname, '../../../fixtures/spring/detection-gradle'))).resolves.toBe(true);
    await expect(adapter.detect(path.resolve(__dirname, '../../../fixtures/spring/not-spring'))).resolves.toBe(false);
  });

  for (const fixtureName of readdirSync(path.resolve(__dirname, '../../../fixtures/spring'))) {
    it(`${fixtureName} matches its scanner-generated strict golden`, async () => {
      const fixture = path.resolve(__dirname, '../../../fixtures/spring', fixtureName);
      const model = await new SpringAdapter().scan(fixture);
      const relative = path.relative(process.cwd(), fixture).split(path.sep).join('/');
      const normalized = JSON.parse(JSON.stringify(model).split(fixture.split(path.sep).join('/')).join('<fixture>').split(relative).join('<fixture>'));
      const golden = path.join(fixture, 'expected.json');
      if (process.env.UPDATE_GOLDENS === '1') await writeFile(golden, `${JSON.stringify(normalized, null, 2)}\n`);
      expect(normalized).toStrictEqual(JSON.parse(await readFile(golden, 'utf8')));
    });
  }
});
