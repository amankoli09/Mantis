import { mkdir, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import process from 'node:process';

const root = path.dirname(fileURLToPath(import.meta.url));
const destination = path.join(root, process.argv.includes('--dist') ? 'dist/wasm' : 'src/wasm');
await mkdir(destination, { recursive: true });
for (const language of ['python', 'java', 'go', 'c_sharp', 'php', 'ruby']) {
  const file = `tree-sitter-${language}.wasm`;
  await copyFile(path.join(root, 'node_modules/tree-sitter-wasms/out', file), path.join(destination, file));
}
