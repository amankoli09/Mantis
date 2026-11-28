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

const FLASK_IMPORT_REGEX = /(?:from\s+flask\s+import|import\s+flask\b)/;
const FLASK_DEP_REGEX = /^\s*flask(?:[<>=!~;]|\s*$)/m;
const PYPROJECT_FLASK_REGEX = /(?:dependencies|requires)\s*=[\s\S]*?["']flask(?:[<>=!~;]|\b)|\[(?:tool\.poetry\.dependencies|project\.dependencies)\][\s\S]*?flask\s*=/;
const PIPFILE_FLASK_REGEX = /\[(?:packages|dev-packages)\][\s\S]*?flask\s*=/;
const SETUP_CFG_FLASK_REGEX = /(?:install_requires|extras_require)[\s\S]*?flask(?:[<>=!~;]|\b)/;
const LOCK_FLASK_REGEX = /(?:name\s*=\s*["']flask["']|\[\[package\]\]\s*name\s*=\s*["']flask["'])/;

async function checkFileContent(filePath: string, pattern: RegExp): Promise<boolean> {
  try {
    const content = await readBoundedFile(filePath, 'manifest', CONFIG_FILE_BYTES);
    return pattern.test(content);
  } catch {
    return false;
  }
}

export async function detectFlask(root: string): Promise<boolean> {
  const absolute = path.resolve(root);

  // 1. package.json (polyglot monorepo check)
  try {
    const pkg = JSON.parse(await readBoundedFile(path.join(absolute, 'package.json'), 'manifest', CONFIG_FILE_BYTES)) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    if (typeof pkg.dependencies?.flask === 'string' || typeof pkg.devDependencies?.flask === 'string') {
      return true;
    }
  } catch {
    /* continue */
  }

  // 2. requirements.txt and requirements/*.txt
  if (await checkFileContent(path.join(absolute, 'requirements.txt'), FLASK_DEP_REGEX)) return true;
  try {
    const reqDir = path.join(absolute, 'requirements');
    const entries = await fs.readdir(reqDir);
    for (const file of entries) {
      if (file.endsWith('.txt')) {
        if (await checkFileContent(path.join(reqDir, file), FLASK_DEP_REGEX)) return true;
      }
    }
  } catch {
    /* no requirements dir */
  }

  // 3. pyproject.toml
  if (await checkFileContent(path.join(absolute, 'pyproject.toml'), PYPROJECT_FLASK_REGEX)) return true;

  // 4. Pipfile
  if (await checkFileContent(path.join(absolute, 'Pipfile'), PIPFILE_FLASK_REGEX)) return true;

  // 5. setup.cfg & setup.py
  if (await checkFileContent(path.join(absolute, 'setup.cfg'), SETUP_CFG_FLASK_REGEX)) return true;
  if (await checkFileContent(path.join(absolute, 'setup.py'), FLASK_DEP_REGEX)) return true;

  // 6. Lock files (poetry.lock, uv.lock)
  if (await checkFileContent(path.join(absolute, 'poetry.lock'), LOCK_FLASK_REGEX)) return true;
  if (await checkFileContent(path.join(absolute, 'uv.lock'), LOCK_FLASK_REGEX)) return true;

  // 7. Check source files for Flask imports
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
        if (FLASK_IMPORT_REGEX.test(content)) return true;
      } catch {
        /* skip unreadable */
      }
    }
  }
  return false;
}

export async function discoverFlaskEntries(
  root: string,
  pythonFiles: Array<{ file: string; source: string; lines: string[] }>
): Promise<EntryDiscovery[]> {
  const apps: EntryDiscovery[] = [];
  const FLASK_INSTANTIATION = /^(\s*)([A-Za-z_]\w*)\s*=\s*Flask\s*\(/gm;
  const CREATE_APP_FACTORY = /^(\s*)def\s+(create_app)\s*\(/gm;

  // 1. AST / Regex discovery from Python sources
  for (const record of pythonFiles) {
    for (const match of record.source.matchAll(FLASK_INSTANTIATION)) {
      const appName = match[2]!;
      const line = record.source.slice(0, match.index ?? 0).split('\n').length;
      apps.push({ appName, filePath: record.file, line });
    }
    for (const match of record.source.matchAll(CREATE_APP_FACTORY)) {
      const appName = match[2]!;
      const line = record.source.slice(0, match.index ?? 0).split('\n').length;
      apps.push({ appName, filePath: record.file, line });
    }
  }

  // 2. Discover from .flaskenv, .env, Dockerfile
  for (const envFile of ['.flaskenv', '.env', 'Dockerfile', 'Procfile']) {
    try {
      const content = await readBoundedFile(path.join(root, envFile), 'manifest', CONFIG_FILE_BYTES);
      const match = content.match(/FLASK_APP\s*=\s*([^\s\n]+)/);
      if (match) {
        apps.push({ appName: match[1]!, filePath: envFile, line: 1 });
      }
    } catch {
      /* continue */
    }
  }

  return apps;
}
