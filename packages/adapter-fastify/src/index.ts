import path from 'node:path';
import { CONFIG_FILE_BYTES, readBoundedFile, type ApiModel, type FrameworkAdapter } from '@mantis/core';
import { scanFastify } from './scanner.js';

/** Source-only framework detection is handled by the CLI's common selector. */
export class FastifyAdapter implements FrameworkAdapter {
  readonly name = 'adapter-fastify';
  async detect(root: string): Promise<boolean> {
    try {
      const pkg = JSON.parse(await readBoundedFile(path.join(root, 'package.json'), 'manifest', CONFIG_FILE_BYTES)) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      return typeof pkg.dependencies?.fastify === 'string' || typeof pkg.devDependencies?.fastify === 'string';
    } catch { return false; }
  }
  async scan(root: string): Promise<ApiModel> {
    return scanFastify(root);
  }
}
