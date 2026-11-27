import { promises as fs } from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE_BYTES, readBoundedFile, type ApiModel, type FrameworkAdapter } from '@mantis/core';
import { scanFlask } from './scanner.js';
export async function detectFlask(root: string): Promise<boolean> {
  for (const file of ['requirements.txt', 'Pipfile', 'pyproject.toml', 'setup.py', 'poetry.lock', 'uv.lock']) try { if (/\bflask\b/i.test(await readBoundedFile(path.join(root, file), 'manifest', CONFIG_FILE_BYTES))) return true; } catch { /* continue */ }
  const pending = [root];
  while (pending.length) { const dir = pending.pop()!; for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [] as import('node:fs').Dirent[])) {
    if (entry.isDirectory() && !['.git', 'node_modules', '.venv', 'venv', '__pycache__'].includes(entry.name)) pending.push(path.join(dir, entry.name));
    if (entry.isFile() && entry.name.endsWith('.py')) try { if (/^\s*(?:from\s+flask\s+import\s+(?:Flask|Blueprint)|import\s+flask)\b/m.test(await readBoundedFile(path.join(dir, entry.name), 'source', CONFIG_FILE_BYTES))) return true; } catch { /* bounded read */ }
  } }
  return false;
}
export class FlaskAdapter implements FrameworkAdapter { readonly name = 'adapter-flask'; detect = detectFlask; async scan(root: string): Promise<ApiModel> { return scanFlask(root); } }
export { scanFlask } from './scanner.js';
