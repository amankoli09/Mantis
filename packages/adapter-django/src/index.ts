import type { ApiModel, FrameworkAdapter } from '@mantis/core';
import { detectDjango } from './detection.js';

export class DjangoAdapter implements FrameworkAdapter {
  readonly name = 'adapter-django';
  async detect(root: string): Promise<boolean> { return detectDjango(root); }
  async scan(root: string): Promise<ApiModel> {
    return { modelVersion: '1.2.0', project: { framework: 'django', language: 'python', root }, endpoints: [], diagnostics: [] };
  }
}

export { detectDjango } from './detection.js';
