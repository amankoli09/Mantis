import path from 'node:path';
import { CONFIG_FILE_BYTES, readBoundedFile, type ApiModel, type FrameworkAdapter } from '@mantis/core';
import { scanNestjs } from './scanner.js';
export async function detectNestjs(root: string): Promise<boolean> {
  try { const pkg = JSON.parse(await readBoundedFile(path.join(root, 'package.json'), 'manifest', CONFIG_FILE_BYTES)) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }; const deps = { ...pkg.dependencies, ...pkg.devDependencies }; return typeof deps['@nestjs/common'] === 'string' && typeof deps['@nestjs/core'] === 'string'; } catch { return false; }
}
export class NestjsAdapter implements FrameworkAdapter {
  readonly name = 'adapter-nestjs';
  detect(root: string): Promise<boolean> { return detectNestjs(root); }
  async scan(root: string): Promise<ApiModel> { return scanNestjs(root); }
}
