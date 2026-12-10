import { promises as fs } from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE_BYTES, readBoundedFile } from '@mantis/core';

export interface EntryDiscovery {
  appName: string;
  filePath: string;
  line: number;
}

export interface DetectionResult {
  detected: boolean;
  apps: EntryDiscovery[];
}

const FASTAPI_IMPORT_REGEX = /(?:from\s+fastapi\s+import|import\s+fastapi\b)/;
const FASTAPI_DEP_REGEX = /^\s*fastapi(?:[<>=!~;]|\s*$)/m;
const PYPROJECT_FASTAPI_REGEX = /(?:dependencies|requires)\s*=[\s\S]*?["']fastapi(?:[<>=!~;]|\b)|\[(?:tool\.poetry\.dependencies|project\.dependencies)\][\s\S]*?fastapi\s*=/;
const PIPFILE_FASTAPI_REGEX = /\[(?:packages|dev-packages)\][\s\S]*?fastapi\s*=/;
const SETUP_CFG_FASTAPI_REGEX = /(?:install_requires|extras_require)[\s\S]*?fastapi(?:[<>=!~;]|\b)/;
const LOCK_FASTAPI_REGEX = /(?:name\s*=\s*["']fastapi["']|\[\[package\]\]\s*name\s*=\s*["']fastapi["'])/;

async function checkFileContent(filePath: string, pattern: RegExp): Promise<boolean> {
  try {
    const content = await readBoundedFile(filePath, 'manifest', CONFIG_FILE_BYTES);
    return pattern.test(content);
  } catch {
    return false;
  }
}

export async function detectFastApi(root: string): Promise<boolean> {
  const absolute = path.resolve(root);

  // 1. package.json (polyglot / monorepo)
  try {
    const pkg = JSON.parse(await readBoundedFile(path.join(absolute, 'package.json'), 'manifest', CONFIG_FILE_BYTES)) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    if (typeof pkg.dependencies?.fastapi === 'string' || typeof pkg.devDependencies?.fastapi === 'string') {
      return true;
    }
  } catch {
    /* continue */
  }

  // 2. requirements.txt and requirements/*.txt / requirements-*.txt
  if (await checkFileContent(path.join(absolute, 'requirements.txt'), FASTAPI_DEP_REGEX)) return true;
  try {
    const reqDir = path.join(absolute, 'requirements');
    const entries = await fs.readdir(reqDir);
    for (const file of entries) {
      if (file.endsWith('.txt')) {
        if (await checkFileContent(path.join(reqDir, file), FASTAPI_DEP_REGEX)) return true;
      }
    }
  } catch {
    /* no requirements dir */
  }

  // 3. pyproject.toml
  if (await checkFileContent(path.join(absolute, 'pyproject.toml'), PYPROJECT_FASTAPI_REGEX)) return true;

  // 4. Pipfile
  if (await checkFileContent(path.join(absolute, 'Pipfile'), PIPFILE_FASTAPI_REGEX)) return true;

  // 5. setup.cfg & setup.py
  if (await checkFileContent(path.join(absolute, 'setup.cfg'), SETUP_CFG_FASTAPI_REGEX)) return true;
  if (await checkFileContent(path.join(absolute, 'setup.py'), FASTAPI_DEP_REGEX)) return true;

  // 6. Lock files (poetry.lock, uv.lock, Pipfile.lock)
  if (await checkFileContent(path.join(absolute, 'poetry.lock'), LOCK_FASTAPI_REGEX)) return true;
  if (await checkFileContent(path.join(absolute, 'uv.lock'), LOCK_FASTAPI_REGEX)) return true;
  if (await checkFileContent(path.join(absolute, 'Pipfile.lock'), LOCK_FASTAPI_REGEX)) return true;

  // 7. Python source files check
  return await scanForPythonImports(absolute);
}

async function scanForPythonImports(dir: string, depth = 0): Promise<boolean> {
  if (depth > 5) return false;
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return false;
  }

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!['node_modules', '.git', 'dist', 'build', 'coverage', '.venv', 'venv', '__pycache__', '.worktrees'].includes(entry.name)) {
        if (await scanForPythonImports(path.join(dir, entry.name), depth + 1)) return true;
      }
    } else if (entry.isFile() && entry.name.endsWith('.py')) {
      try {
        const content = await readBoundedFile(path.join(dir, entry.name), 'source', CONFIG_FILE_BYTES);
        if (FASTAPI_IMPORT_REGEX.test(content)) return true;
      } catch {
        /* skip unreadable */
      }
    }
  }
  return false;
}

export async function discoverFastApiEntries(_root: string, pythonFiles: Array<{ file: string; source: string; lines: string[] }>): Promise<EntryDiscovery[]> {
  const apps: EntryDiscovery[] = [];
  const FASTAPI_INSTANTIATION = /^(\s*)([A-Za-z_]\w*)\s*=\s*FastAPI\s*\(/gm;

  for (const record of pythonFiles) {
    for (const match of record.source.matchAll(FASTAPI_INSTANTIATION)) {
      const appName = match[2]!;
      const line = record.source.slice(0, match.index ?? 0).split('\n').length;
      apps.push({ appName, filePath: record.file, line });
    }
  }

  return apps;
}
