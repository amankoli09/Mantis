import { promises as fs } from 'node:fs';
import path from 'node:path';

const HONO_IMPORT = /(?:from\s*['"]hono(?:\/[^'"]*)?['"]|require\s*\(\s*['"]hono(?:\/[^'"]*)?['"]\s*\))/;
export async function detectHono(root: string): Promise<boolean> {
  try {
    const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')) as {dependencies?:Record<string,string>;devDependencies?:Record<string,string>};
    if (typeof pkg.dependencies?.hono === 'string' || typeof pkg.devDependencies?.hono === 'string') return true;
  } catch { /* source evidence remains useful */ }
  const visit = async (dir: string): Promise<boolean> => {
    let entries: import('node:fs').Dirent[]; try { entries = await fs.readdir(dir, {withFileTypes:true}); } catch { return false; }
    for (const entry of entries.sort((a,b) => a.name.localeCompare(b.name))) {
      if (entry.isDirectory() && !['node_modules','.git','dist','build','coverage'].includes(entry.name) && await visit(path.join(dir, entry.name))) return true;
      if (entry.isFile() && /\.[cm]?[jt]s$/.test(entry.name)) try { if (HONO_IMPORT.test(await fs.readFile(path.join(dir,entry.name),'utf8'))) return true; } catch { /* unreadable */ }
    }
    return false;
  };
  return visit(root);
}
