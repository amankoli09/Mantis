import type { ApiModel, FrameworkAdapter } from '@mantis/core';
import { detectHono } from './detector.js';
import { scanHono } from './scanner.js';
export class HonoAdapter implements FrameworkAdapter {
  readonly name = 'adapter-hono';
  detect(root: string): Promise<boolean> { return detectHono(root); }
  scan(root: string): Promise<ApiModel> { return scanHono(root); }
}
