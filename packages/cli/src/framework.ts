import path from 'node:path';
import { promises as fs } from 'node:fs';
import type { FrameworkAdapter } from '@mantis/core';
import { detectPolyglot, PolyglotAdapter } from './adapters/polyglot.js';

export type ProjectFramework = 'express' | 'fastify' | 'hono' | 'koa' | 'nestjs' | 'nextjs' | 'fastapi' | 'flask' | 'django' | 'spring' | 'go' | 'aspnet' | 'laravel' | 'rails';
export const PROJECT_FRAMEWORKS: readonly ProjectFramework[] = ['express', 'fastify', 'hono', 'koa', 'nestjs', 'nextjs', 'fastapi', 'flask', 'django', 'spring', 'go', 'aspnet', 'laravel', 'rails'];
export function parseAdapterName(name?: string): ProjectFramework | undefined {
  if (name === undefined) return undefined;
  if (!PROJECT_FRAMEWORKS.includes(name as ProjectFramework)) throw new Error(`Unknown adapter "${name}". Choose from ${PROJECT_FRAMEWORKS.join(', ')}.`);
  return name as ProjectFramework;
}
export type FrameworkDetection =
  | { status: 'selected'; framework: ProjectFramework }
  | { status: 'ambiguous' }
  | { status: 'not-found' };

export const NO_FRAMEWORK_MESSAGE = 'No supported API framework project found here. Try: mantis scan <path-to-your-backend>';
export const MIXED_FRAMEWORK_MESSAGE = 'Multiple frameworks were detected. Scan a framework-specific app subfolder; automatic selection would be ambiguous.';

/** Lightweight selection; framework scanner modules are imported only after selection. */
export async function detectProjectFramework(root: string): Promise<FrameworkDetection> {
  const resolved = await fs.realpath(root);
  const found = new Set<ProjectFramework>();
  const entries = new Set<string>();
  let parsedEntry = false;
  try {
    const pkg = JSON.parse(await fs.readFile(path.join(resolved, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, unknown>; devDependencies?: Record<string, unknown>; main?: string; module?: string;
    };
    for (const framework of ['express', 'fastify', 'hono', 'koa'] as const) {
      if (typeof pkg.dependencies?.[framework] === 'string' || typeof pkg.devDependencies?.[framework] === 'string') found.add(framework);
    }
    if (typeof pkg.dependencies?.['@nestjs/core'] === 'string' || typeof pkg.devDependencies?.['@nestjs/core'] === 'string' ||
        typeof pkg.dependencies?.['@nestjs/common'] === 'string' || typeof pkg.devDependencies?.['@nestjs/common'] === 'string') {
      found.add('nestjs');
    }
    if (typeof pkg.dependencies?.['next'] === 'string' || typeof pkg.devDependencies?.['next'] === 'string') found.add('nextjs');
    for (const entry of [pkg.main, pkg.module]) if (typeof entry === 'string') entries.add(entry);
  } catch { /* Source-only projects remain detectable. */ }
  for (const dir of ['', 'src/']) for (const file of ['app', 'server', 'index']) {
    for (const ext of ['js', 'cjs', 'mjs', 'ts', 'cts', 'mts']) entries.add(`${dir}${file}.${ext}`);
  }
  for (const entry of entries) {
    try {
      const file = await fs.realpath(path.resolve(resolved, entry));
      const relative = path.relative(resolved, file);
      if (relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) continue;
      const stat = await fs.stat(file);
      if (!stat.isFile() || stat.size > 1024 * 1024) continue;
      const source = await fs.readFile(file, 'utf8');
      if (source.includes('\0')) continue;
      const { parse } = await import('@babel/parser');
      const ast = parse(source, { sourceType: 'unambiguous', plugins: ['typescript', 'jsx', 'decorators-legacy'] });
      parsedEntry = true;
      const visit = (value: unknown): void => {
        if (!value || typeof value !== 'object') return;
        const node = value as Record<string, unknown>;
        if (node.type === 'ImportDeclaration' && node.importKind !== 'type') {
          const specifier = (node.source as { value?: unknown })?.value;
          if (specifier === 'express' || specifier === 'fastify' || specifier === 'hono' || specifier === 'koa') found.add(specifier);
          if (specifier === '@nestjs/common' || specifier === '@nestjs/core') found.add('nestjs');
        }
        if (node.type === 'CallExpression') {
          const callee = node.callee as { type?: string; name?: string };
          const first = (node.arguments as Array<{ type?: string; value?: unknown }>)?.[0];
          if (callee?.type === 'Identifier' && callee.name === 'require' && first?.type === 'StringLiteral') {
            if (first.value === 'express' || first.value === 'fastify' || first.value === 'hono' || first.value === 'koa') found.add(first.value);
            if (first.value === '@nestjs/common' || first.value === '@nestjs/core') found.add('nestjs');
          }
        }
        for (const [key, child] of Object.entries(node)) {
          if (key === 'loc' || key === 'comments' || key.endsWith('Comments')) continue;
          if (Array.isArray(child)) child.forEach(visit);
          else if (child && typeof child === 'object') visit(child);
        }
      };
      visit(ast.program);
    } catch { /* Unreadable or unparseable entry: preserve manifest evidence. */ }
  }
  if (found.size > 1) return { status: 'ambiguous' };
  for (const stack of ['aspnet', 'laravel', 'rails'] as const) {
    if (await detectPolyglot(resolved, stack)) found.add(stack);
  }
  if (found.size > 1) return { status: 'ambiguous' };
  const detected = [...found][0];
  if (detected) return { status: 'selected', framework: detected };
  // Python, Java (Spring), and Go adapters use source/manifest-level detection
  // because they do not have a package.json. Keep this lazy so JS projects do
  // not load their parsers unless their normal entry-point scan found nothing.
  try {
    const [{ scanFastApi }, { detectFlask }, { detectDjango }, { detectSpring }, { detectGo }] = await Promise.all([
      import('@mantis/adapter-fastapi'),
      import('@mantis/adapter-flask'),
      import('@mantis/adapter-django'),
      import('@mantis/adapter-spring'),
      import('@mantis/adapter-go'),
    ]);
    if (await scanFastApi(resolved, { detectOnly: true })) return { status: 'selected', framework: 'fastapi' };
    if (await detectFlask(resolved)) return { status: 'selected', framework: 'flask' };
    if (await detectDjango(resolved)) return { status: 'selected', framework: 'django' };
    if (await detectSpring(resolved)) return { status: 'selected', framework: 'spring' };
    if (await detectGo(resolved)) return { status: 'selected', framework: 'go' };
  } catch { /* Preserve the normal not-found result for incomplete projects. */ }
  if (parsedEntry) return { status: 'not-found' };
  // Retain Express's existing source-walk fallback for nonstandard entry layouts.
  const { detectExpress } = await import('@mantis/adapter-express');
  return (await detectExpress(resolved)).detected ? { status: 'selected', framework: 'express' } : { status: 'not-found' };
}

export async function loadProjectAdapter(root: string, requested?: ProjectFramework): Promise<FrameworkAdapter> {
  if (requested) return loadNamedAdapter(requested);
  const detection = await detectProjectFramework(root);
  if (detection.status === 'ambiguous') throw new Error(MIXED_FRAMEWORK_MESSAGE);
  if (detection.status === 'not-found') throw new Error(NO_FRAMEWORK_MESSAGE);
  return loadNamedAdapter(detection.framework);
}

async function loadNamedAdapter(framework: ProjectFramework): Promise<FrameworkAdapter> {
  const detection = { framework };
  if (framework === 'aspnet' || framework === 'laravel' || framework === 'rails') return new PolyglotAdapter(framework);
  if (detection.framework === 'nestjs') {
    const { NestjsAdapter } = await import('@mantis/adapter-nestjs');
    return new NestjsAdapter();
  }
  if (detection.framework === 'fastify') {
    const { FastifyAdapter } = await import('@mantis/adapter-fastify');
    return new FastifyAdapter();
  }
  if (detection.framework === 'hono') {
    const { HonoAdapter } = await import('@mantis/adapter-hono');
    return new HonoAdapter();
  }
  if (detection.framework === 'koa') {
    const { KoaAdapter } = await import('@mantis/adapter-koa');
    return new KoaAdapter();
  }
  if (detection.framework === 'nextjs') {
    const { NextjsAdapter } = await import('@mantis/adapter-nextjs');
    return new NextjsAdapter();
  }
  if (detection.framework === 'fastapi') {
    const { FastApiAdapter } = await import('@mantis/adapter-fastapi');
    return new FastApiAdapter();
  }
  if (detection.framework === 'flask') {
    const { FlaskAdapter } = await import('@mantis/adapter-flask');
    return new FlaskAdapter();
  }
  if (detection.framework === 'django') {
    const { DjangoAdapter } = await import('@mantis/adapter-django');
    return new DjangoAdapter();
  }
  if (detection.framework === 'spring') {
    const { SpringAdapter } = await import('@mantis/adapter-spring');
    return new SpringAdapter();
  }
  if (detection.framework === 'go') {
    const { GoAdapter } = await import('@mantis/adapter-go');
    return new GoAdapter();
  }
  const { ExpressAdapter } = await import('@mantis/adapter-express');
  return new ExpressAdapter();
}

/** Detect and scan any adapter shipped with the CLI. */
export async function scanProjectWithAdapter(root: string, requested?: ProjectFramework) {
  const adapter = await loadProjectAdapter(root, requested);
  return adapter.scan(root);
}
