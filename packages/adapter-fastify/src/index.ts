import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { ApiModel, FrameworkAdapter } from '@mantis/core';

export const FASTIFY_SCAFFOLD_MESSAGE = 'Fastify detected, but route extraction is not implemented yet (issue #95). No routes were scanned and no requests were sent.';

/** Scaffold only. Source-only detection is handled by the CLI's common selector. */
export class FastifyAdapter implements FrameworkAdapter {
  readonly name = 'adapter-fastify';
  async detect(root: string): Promise<boolean> {
    try {
      const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      return typeof pkg.dependencies?.fastify === 'string' || typeof pkg.devDependencies?.fastify === 'string';
    } catch { return false; }
  }
  async scan(_root: string): Promise<ApiModel> {
    void _root;
    throw new Error(FASTIFY_SCAFFOLD_MESSAGE);
  }
}
