import path from 'node:path';
import { CONFIG_FILE_BYTES, readBoundedFile, type ApiModel, type FrameworkAdapter } from '@mantis/core';
import { scanFastApi } from './scanner.js';

export class FastApiAdapter implements FrameworkAdapter {
  readonly name = 'adapter-fastapi';
  async detect(root: string): Promise<boolean> {
    try {
      const pkg = JSON.parse(await readBoundedFile(path.join(root, 'package.json'), 'manifest', CONFIG_FILE_BYTES)) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      if (typeof pkg.dependencies?.fastapi === 'string' || typeof pkg.devDependencies?.fastapi === 'string') return true;
    } catch { /* source-only projects are supported */ }
    return (await scanFastApi(root, { detectOnly: true })) as boolean;
  }
  async scan(root: string): Promise<ApiModel> { return (await scanFastApi(root)) as ApiModel; }
}

export { scanFastApi } from './scanner.js';
