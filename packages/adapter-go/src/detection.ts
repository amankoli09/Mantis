import { promises as fs } from 'node:fs';
import path from 'node:path';

const ROUTERS = ['github.com/gin-gonic/gin', 'github.com/go-chi/chi', 'github.com/labstack/echo'] as const;
const SKIP = new Set(['vendor', '.git', 'node_modules', 'dist', 'build', 'coverage', '.worktrees']);

async function goFiles(root: string, relative = ''): Promise<string[]> {
  let entries: import('node:fs').Dirent[];
  try { entries = await fs.readdir(path.join(root, relative), { withFileTypes: true }); } catch { return []; }
  const files: string[] = [];
  for (const entry of entries) {
    const next = path.join(relative, entry.name);
    if (entry.isDirectory() && !SKIP.has(entry.name)) files.push(...await goFiles(root, next));
    else if (entry.isFile() && entry.name.endsWith('.go') && !entry.name.endsWith('_test.go')) files.push(next);
  }
  return files;
}

async function manifests(root: string, relative = ''): Promise<string[]> {
  let entries: import('node:fs').Dirent[];
  try { entries = await fs.readdir(path.join(root, relative), { withFileTypes: true }); } catch { return []; }
  const found: string[] = [];
  for (const entry of entries) {
    const next = path.join(relative, entry.name);
    if (entry.isDirectory() && !SKIP.has(entry.name)) found.push(...await manifests(root, next));
    else if (entry.isFile() && entry.name === 'go.mod') found.push(next);
  }
  return found;
}

/** Static evidence only: no Go source is compiled, loaded, or executed. */
export async function detectGo(root: string): Promise<boolean> {
  for (const manifest of await manifests(root)) {
    try {
      const source = await fs.readFile(path.join(root, manifest), 'utf8');
      if (ROUTERS.some((router) => source.includes(router))) return true;
    } catch { /* unreadable manifests are not detection evidence */ }
  }
  for (const file of await goFiles(root)) {
    try {
      const source = await fs.readFile(path.join(root, file), 'utf8');
      if (/\b(?:http\.)?(?:Handle(?:Func)?|NewServeMux)\s*\(/.test(source) ||
          /\b(?:gin\.(?:New|Default)|chi\.NewRouter|echo\.New)\s*\(/.test(source)) return true;
    } catch { /* unreadable sources are not detection evidence */ }
  }
  return false;
}
