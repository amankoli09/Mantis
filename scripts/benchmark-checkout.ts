import path from 'node:path';
import { promises as fs } from 'node:fs';
import { execFileSync } from 'node:child_process';

interface Repo { name: string; url: string; commit: string }
interface Operations {
  exists: (file: string) => Promise<boolean>;
  mkdir: (dir: string) => Promise<void>;
  git: (args: string[]) => string;
}

const operations: Operations = {
  exists: async (file) => fs.access(file).then(() => true, () => false),
  mkdir: async (dir) => { await fs.mkdir(dir, { recursive: true }); },
  git: (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
};

export async function ensureBenchmarkRepo(repo: Repo, clonesDir: string, ops: Operations = operations): Promise<string> {
  if (!/^[a-f0-9]{40}$/i.test(repo.commit) || path.basename(repo.name) !== repo.name || repo.name === '.' || repo.name === '..') {
    throw new Error('Invalid benchmark repository name or commit');
  }
  const target = path.join(clonesDir, repo.name);
  if (await ops.exists(target)) {
    const origin = ops.git(['-C', target, 'remote', 'get-url', 'origin']).trim();
    if (origin !== repo.url) throw new Error(`Benchmark origin does not match: ${target}`);
    if (ops.git(['-C', target, 'status', '--porcelain', '--ignored']).trim()) {
      throw new Error(`Benchmark checkout contains uncommitted or ignored files: ${target}`);
    }
  } else {
    await ops.mkdir(clonesDir);
    ops.git(['clone', '--no-checkout', '--', repo.url, target]);
  }
  ops.git(['-C', target, 'checkout', '--detach', repo.commit]);
  const actual = ops.git(['-C', target, 'rev-parse', 'HEAD']).trim();
  if (actual.toLowerCase() !== repo.commit.toLowerCase()) throw new Error(`Benchmark HEAD does not match ${repo.commit}: ${target}`);
  return target;
}
