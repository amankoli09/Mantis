import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectFlask, discoverFlaskEntries, FlaskAdapter } from '../src/index.js';

const tempDirs: string[] = [];

async function makeTempProject(files: Record<string, string>): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-flask-detect-'));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
  }
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

describe('Flask detection and entry discovery', () => {
  it('detects Flask in requirements.txt and sub-requirements', async () => {
    const dir1 = await makeTempProject({ 'requirements.txt': 'flask>=3.0.0\nrequests==2.31.0\n' });
    expect(await detectFlask(dir1)).toBe(true);

    const dir2 = await makeTempProject({ 'requirements/prod.txt': 'flask==3.0.2\n' });
    expect(await detectFlask(dir2)).toBe(true);
  });

  it('detects Flask in pyproject.toml, Pipfile, and lockfiles', async () => {
    const dirPy = await makeTempProject({ 'pyproject.toml': '[project]\ndependencies = ["flask>=2.3"]\n' });
    expect(await detectFlask(dirPy)).toBe(true);

    const dirPip = await makeTempProject({ Pipfile: '[packages]\nflask = "*"\n' });
    expect(await detectFlask(dirPip)).toBe(true);

    const dirLock = await makeTempProject({ 'uv.lock': '[[package]]\nname = "flask"\nversion = "3.0.3"\n' });
    expect(await detectFlask(dirLock)).toBe(true);
  });

  it('returns false for non-Flask Python projects', async () => {
    const dir = await makeTempProject({
      'requirements.txt': 'fastapi==0.115.0\n',
      'app.py': 'from fastapi import FastAPI\napp = FastAPI()\n',
    });
    expect(await detectFlask(dir)).toBe(false);
  });

  it('discovers multiple Flask apps, create_app factories, and .flaskenv entries', async () => {
    const dir = await makeTempProject({
      '.flaskenv': 'FLASK_APP=wsgi:application\n',
      'app.py': 'from flask import Flask\napp = Flask(__name__)\ndef create_app():\n    return Flask(__name__)\n',
    });
    const source = await fs.readFile(path.join(dir, 'app.py'), 'utf8');
    const entries = await discoverFlaskEntries(dir, [{ file: 'app.py', source, lines: source.split('\n') }]);
    expect(entries.map((e) => e.appName)).toEqual(['app', 'create_app', 'wsgi:application']);

    const adapter = new FlaskAdapter();
    expect(adapter.name).toBe('adapter-flask');
    expect(await adapter.detect(dir)).toBe(true);
  });
});
