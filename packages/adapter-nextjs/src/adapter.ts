import type { ApiModel, FrameworkAdapter } from '@mantis/core';
import { detectNextjs } from './detector.js';
import { scanNextjsProject } from './scanner.js';

export class NextjsAdapter implements FrameworkAdapter {
  readonly name = 'adapter-nextjs';
  detect(projectRoot: string): Promise<boolean> { return detectNextjs(projectRoot); }
  scan(projectRoot: string): Promise<ApiModel> { return scanNextjsProject(projectRoot); }
}
