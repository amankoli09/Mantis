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
const medianMs = (sorted[9] + sorted[10]) / 2;
console.log(JSON.stringify({ cli, runs: samples.length, medianMs, minMs: sorted[0], maxMs: sorted[19], samplesMs: samples }, null, 2));
const budget = process.argv[3] === undefined ? undefined : Number(process.argv[3]);
if (budget !== undefined && (!Number.isFinite(budget) || budget <= 0 || medianMs > budget)) {
  console.error(`Startup median ${medianMs} ms exceeds or has invalid budget ${process.argv[3]} ms`);
  process.exitCode = 1;
}
