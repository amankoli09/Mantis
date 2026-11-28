import type { ApiModel, FrameworkAdapter } from '@mantis/core';
import { detectSpring, scanSpring } from './scanner.js';

export class SpringAdapter implements FrameworkAdapter {
  readonly name = 'adapter-spring';
  async detect(root: string): Promise<boolean> { return detectSpring(root); }
  async scan(root: string): Promise<ApiModel> { return scanSpring(root); }
}

export { detectSpring, scanSpring } from './scanner.js';
