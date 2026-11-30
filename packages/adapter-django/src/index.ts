import type { ApiModel, FrameworkAdapter } from '@mantis/core';
import { detectDjango } from './detection.js';
import { scanDjango } from './scanner.js';

export class DjangoAdapter implements FrameworkAdapter {
  readonly name = 'adapter-django';
  async detect(root: string): Promise<boolean> { return detectDjango(root); }
  async scan(root: string): Promise<ApiModel> { return scanDjango(root); }
}

export { detectDjango } from './detection.js';
export { scanDjango } from './scanner.js';
