import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { scanFlask } from '../src/scanner.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/flask');
const normalize = (value: unknown, fixture: string) => JSON.parse(JSON.stringify(value).replaceAll(path.join(root, fixture).split(path.sep).join('/'), '<fixture>').replaceAll(`fixtures/flask/${fixture}`, '<fixture>').replaceAll('../../<fixture>', '<fixture>'));
const fixtures = (await fs.readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
describe('Flask fixture goldens', () => {
  for (const fixture of fixtures) it(fixture, async () => {
    const expected = JSON.parse(await fs.readFile(path.join(root, fixture, 'expected.json'), 'utf8'));
    expect(normalize(await scanFlask(path.join(root, fixture)), fixture)).toEqual(normalize(expected, fixture));
  });
});
