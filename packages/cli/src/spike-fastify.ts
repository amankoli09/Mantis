// Temporary spike wiring. This branch must never be merged or published.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fastifySpike } from '../../../spike/fastify-adapter.js';

export async function isFastifySpikeFixture(root: string): Promise<boolean> {
  if (process.env.MANTIS_FASTIFY_SPIKE !== '1') return false;
  try {
    const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')) as { name?: string };
    return pkg.name === 'fastify-spike-fixture' && await fastifySpike.detect(root);
  } catch { return false; }
}

export { fastifySpike };
