import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { ApiModel, FrameworkAdapter } from '@mantis/core';
import { scanFastify } from './scanner.js';

/** Source-only framework detection is handled by the CLI's common selector. */
export class FastifyAdapter implements FrameworkAdapter {
  readonly name = 'adapter-fastify';
  async detect(root: string): Promise<boolean> {
    try {
      const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      return typeof pkg.dependencies?.fastify === 'string' || typeof pkg.devDependencies?.fastify === 'string';
    } catch { return false; }
  }
  async scan(root: string): Promise<ApiModel> {
    return scanFastify(root);
  }
}
