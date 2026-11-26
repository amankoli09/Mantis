import path from 'node:path';
import { CONFIG_FILE_BYTES, readBoundedFile, type ApiModel, type FrameworkAdapter } from '@mantis/core';
import { scanNestjs } from './scanner.js';
export class NestjsAdapter implements FrameworkAdapter {
  readonly name = 'adapter-nestjs';
  async detect(root: string): Promise<boolean> {
    try { const pkg = JSON.parse(await readBoundedFile(path.join(root, 'package.json'), 'manifest', CONFIG_FILE_BYTES)) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }; const deps = { ...pkg.dependencies, ...pkg.devDependencies }; return typeof deps['@nestjs/common'] === 'string' && (typeof deps['@nestjs/core'] === 'string' || typeof deps['@nestjs/platform-express'] === 'string' || typeof deps['@nestjs/platform-fastify'] === 'string'); } catch { return false; }
  }
  async scan(root: string): Promise<ApiModel> { return scanNestjs(root); }
}
