import { defineConfig } from 'tsup';
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

export default defineConfig({
  entry: ['src/index.ts', 'src/bin.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  async onSuccess() {
    await mkdir('dist/wasm', { recursive: true });
    await Promise.all([
      ...['python', 'java', 'go', 'c_sharp', 'php', 'ruby'].map(language => copyFile(
        path.join('../parser-wasm/src/wasm', `tree-sitter-${language}.wasm`),
        path.join('dist/wasm', `tree-sitter-${language}.wasm`),
      )),
      copyFile('../parser-wasm/node_modules/web-tree-sitter/tree-sitter.wasm', 'dist/tree-sitter.wasm'),
    ]);
  },
  sourcemap: false,
  noExternal: [
    '@mantis/core',
    '@mantis/adapter-express',
    '@mantis/adapter-fastify',
    '@mantis/adapter-hono',
    '@mantis/adapter-koa',
    '@mantis/adapter-nestjs',
    '@mantis/adapter-nextjs',
    '@mantis/adapter-fastapi',
    '@mantis/adapter-flask',
    '@mantis/adapter-django',
    '@mantis/adapter-spring',
    '@mantis/adapter-go',
    '@mantis/parser-wasm',
    '@mantis/runner',
  ],
  external: [
    '@babel/parser',
    '@babel/traverse',
    '@babel/types',
    'commander',
    'cross-spawn',
    'picocolors',
    'undici',
    'yaml',
    'zod',
  ],
});
