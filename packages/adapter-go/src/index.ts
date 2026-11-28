import type { ApiModel, FrameworkAdapter } from '@mantis/core';
import { detectGo } from './detection.js';

export class GoAdapter implements FrameworkAdapter {
  readonly name = 'adapter-go';
  async detect(root: string): Promise<boolean> { return detectGo(root); }
  async scan(_root: string): Promise<ApiModel> { throw new Error('Go scanning has not been initialized'); }
}

export { detectGo } from './detection.js';
