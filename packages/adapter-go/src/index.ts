import type { ApiModel, FrameworkAdapter } from '@mantis/core';
import { detectGo } from './detection.js';
import { scanGo } from './scanner.js';

export class GoAdapter implements FrameworkAdapter {
  readonly name = 'adapter-go';
  async detect(root: string): Promise<boolean> { return detectGo(root); }
  async scan(root: string): Promise<ApiModel> { return scanGo(root); }
}

export { detectGo } from './detection.js';
export { scanGo } from './scanner.js';
