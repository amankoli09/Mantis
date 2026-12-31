import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import console from 'node:console';
import { compareRouteInventory } from './route-inventory-metrics.mjs';

const names = ['node-todo', 'express-mongoose-es6-rest-api', 'express-rest-es2017-boilerplate', 'node-express-boilerplate', 'realworld'];
for (const name of names) {
  const truth = JSON.parse(readFileSync(`benchmarks/${name}/truth.json`, 'utf8'));
  const checkout = `benchmarks/.clones/${name}`;
  const revision = spawnSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  if (revision.status !== 0 || revision.stdout.trim() !== truth.commit) {
    throw new Error(`${name}: checkout must match ${truth.commit}`);
  }
  const scan = spawnSync(process.execPath, ['packages/cli/dist/bin.js', 'scan', checkout, '--adapter', 'express', '--json'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (scan.status !== 0) throw new Error(`${name}: ${scan.stderr}`);
  const model = JSON.parse(scan.stdout);
  const metrics = compareRouteInventory(truth.endpoints.map((e) => `${e.method} ${e.path}`), model.endpoints.map((e) => e.id), true);
  console.log(JSON.stringify({ name, commit: truth.commit, ...metrics, uncertain: model.endpoints.filter((e) => e.confidence === 'uncertain').length }));
}
