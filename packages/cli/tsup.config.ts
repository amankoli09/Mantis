import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/bin.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  publicDir: '../parser-wasm/src/wasm',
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
    '@mantis/parser-wasm',
    '@mantis/runner',
  ],
  external: [
    '@babel/parser',
    '@babel/traverse',
    '@babel/types',
    'commander',
    'picocolors',
    'undici',
    'yaml',
    'zod',
  ],
});
