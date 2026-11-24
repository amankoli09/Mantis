import path from 'node:path';
import { CONFIG_FILE_BYTES, readBoundedFile, type ApiModel, type FrameworkAdapter } from '@mantis/core';
import { scanKoa } from './scanner.js';

const companions = ['@koa/router', 'koa-router', 'koa-route', 'koa-tree-router', 'koa-joi-router', '@koa/bodyparser', 'koa-bodyparser', 'koa-body'];
export async function detectKoa(root: string): Promise<boolean> {
  try { const pkg = JSON.parse(await readBoundedFile(path.join(root, 'package.json'), 'manifest', CONFIG_FILE_BYTES)) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }; const all = { ...pkg.dependencies, ...pkg.devDependencies }; return typeof all.koa === 'string' && companions.some(name => typeof all[name] === 'string'); } catch { return false; }
}
export class KoaAdapter implements FrameworkAdapter { readonly name = 'adapter-koa'; detect(root: string): Promise<boolean> { return detectKoa(root); } scan(root: string): Promise<ApiModel> { return scanKoa(root); } }
