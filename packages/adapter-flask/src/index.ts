import type { ApiModel, FrameworkAdapter } from '@mantis/core';
import { detectFlask } from './detection.js';
import { scanFlask } from './scanner.js';

export { detectFlask, discoverFlaskEntries } from './detection.js';
export { scanFlask } from './scanner.js';

export class FlaskAdapter implements FrameworkAdapter {
  readonly name = 'adapter-flask';
  detect = detectFlask;
  async scan(root: string): Promise<ApiModel> {
    return scanFlask(root);
  }
}
