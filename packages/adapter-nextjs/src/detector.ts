import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';

/** Detect Next conservatively from a dependency plus a recognised routing root. */
export async function detectNextjs(projectRoot: string): Promise<boolean> {
  const roots = ['app', 'src/app', 'pages', 'src/pages'];
  if (!roots.some((root) => existsSync(path.join(projectRoot, root)))) return false;
  try {
    const raw = await readFile(path.join(projectRoot, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    return Boolean(pkg.dependencies?.next ?? pkg.devDependencies?.next);
  } catch {
    return false;
  }
}
