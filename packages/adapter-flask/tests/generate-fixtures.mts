import { promises as fs } from 'node:fs';
import path from 'node:path';
import { scanFlask } from '../src/scanner.js';
const root = path.resolve(process.cwd(), '../../fixtures/flask');
const normalize = (value: unknown, fixture: string) => JSON.parse(JSON.stringify(value).replaceAll(path.join(root, fixture).split(path.sep).join('/'), '<fixture>').replaceAll(`fixtures/flask/${fixture}`, '<fixture>'));
for (const entry of (await fs.readdir(root, { withFileTypes: true })).filter((item) => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) await fs.writeFile(path.join(root, entry.name, 'expected.json'), `${JSON.stringify(normalize(await scanFlask(path.join(root, entry.name)), entry.name), null, 2)}\n`);
