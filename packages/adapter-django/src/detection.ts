import { promises as fs } from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE_BYTES, readBoundedFile } from '@mantis/core';

const IGNORED = new Set(['.git', '.venv', 'venv', '__pycache__', 'node_modules', 'dist', 'build']);
const DEPENDENCY = /(?:^|\n)\s*(?:django|djangorestframework|django-ninja|djangorestframework-simplejwt)\b/i;
const IMPORT = /(?:from\s+django(?:\.|\s)|import\s+django\b|from\s+rest_framework(?:\.|\s)|import\s+rest_framework\b)/;

async function has(file: string, pattern: RegExp): Promise<boolean> {
  try { return pattern.test(await readBoundedFile(file, 'manifest', CONFIG_FILE_BYTES)); } catch { return false; }
}

async function walk(root: string, depth = 0): Promise<boolean> {
  if (depth > 5) return false;
  let entries: import('node:fs').Dirent[];
  try { entries = await fs.readdir(root, { withFileTypes: true }); } catch { return false; }
  for (const entry of entries) {
    const target = path.join(root, entry.name);
    if (entry.isDirectory() && !IGNORED.has(entry.name) && await walk(target, depth + 1)) return true;
    if (entry.isFile() && entry.name.endsWith('.py') && await has(target, IMPORT)) return true;
  }
  return false;
}

export async function detectDjango(root: string): Promise<boolean> {
  const absolute = path.resolve(root);
  for (const manifest of ['requirements.txt', 'pyproject.toml', 'Pipfile', 'setup.py', 'poetry.lock', 'uv.lock']) {
    if (await has(path.join(absolute, manifest), DEPENDENCY)) return true;
  }
  if (await has(path.join(absolute, 'manage.py'), /DJANGO_SETTINGS_MODULE/)) return true;
  return walk(absolute);
}
