import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanKoa } from '../src/scanner.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
for (const name of (await readdir(fixtures)).sort()) {
  const root = path.join(fixtures, name);
  await writeFile(path.join(root, 'expected.json'), `${JSON.stringify(await scanKoa(root), null, 2)}\n`);
}
