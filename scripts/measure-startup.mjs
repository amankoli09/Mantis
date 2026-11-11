import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import console from 'node:console';

const cli = process.argv[2];
if (!cli) throw new Error('Usage: node scripts/measure-startup.mjs /path/to/dist/index.js');
const samples = [];
for (let i = 0; i < 20; i++) {
  const start = performance.now();
  const result = spawnSync(process.execPath, [cli, '--version'], { encoding: 'utf8', timeout: 5000 });
  if (result.status !== 0 || !result.stdout.trim()) throw new Error(result.stderr || String(result.error));
  samples.push(performance.now() - start);
}
const sorted = [...samples].sort((a, b) => a - b);
console.log(JSON.stringify({ cli, runs: samples.length, medianMs: (sorted[9] + sorted[10]) / 2, minMs: sorted[0], maxMs: sorted[19], samplesMs: samples }, null, 2));
