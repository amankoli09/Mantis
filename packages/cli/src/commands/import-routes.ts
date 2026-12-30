import { promises as fs } from 'node:fs';
import { readBoundedFile, CONFIG_FILE_BYTES, assertBoundedInput } from '@mantis/core';
import { resolveSafeOutputPath } from '@mantis/runner';

const verbs = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
type Row = Record<string, unknown>;

/** Convert a runtime route inventory into a standalone OpenAPI document. */
export function routeInventoryToOpenApi(input: unknown, format: string): object {
  assertBoundedInput(input);
  if (!Array.isArray(input)) throw new Error('Route inventory must be a JSON array');
  if (!['laravel', 'generic'].includes(format)) throw new Error('Format must be laravel or generic');
  const paths: Record<string, Record<string, unknown>> = {};
  for (const entry of input) {
    if (!entry || typeof entry !== 'object') throw new Error('Each route must be an object');
    const row = entry as Row;
    const rawMethod = row.method;
    const rawPath = format === 'laravel' ? row.uri : row.path;
    if (typeof rawMethod !== 'string' || typeof rawPath !== 'string') throw new Error('Each route needs a method and path or uri');
    const route = '/' + rawPath.replace(/^\/+/, '');
    const literalParts = route.replace(/\{\*{0,2}[A-Za-z_][\w-]*\??\}/g, '');
    if (/[?#\\{}()]/.test(literalParts) || route.split('/').some(p => p === '.' || p === '..')) {
      throw new Error(`Unsupported route template: ${route}`);
    }
    // Optional trailing parameters produce both concrete templates.
    const variants = [route];
    let shorter = route;
    while (/\/\{[A-Za-z_][\w-]*\?\}$/.test(shorter)) {
      shorter = shorter.replace(/\/\{[A-Za-z_][\w-]*\?\}$/, '') || '/';
      variants.push(shorter);
    }
    for (const variant of variants) {
      const normalized = variant.replace(/\{\*{1,2}([A-Za-z_][\w-]*)\}/g, '{$1}').replace(/\{([A-Za-z_][\w-]*)\?\}/g, '{$1}');
      const params = [...normalized.matchAll(/\{([^}]+)\}/g)].map(m => ({
        name: m[1], in: 'path', required: true, schema: { type: 'string' },
        ...(variant.includes('{*' + m[1] + '}') || variant.includes('{**' + m[1] + '}') ? { 'x-mantis-catch-all': true } : {}),
      }));
      for (const method of rawMethod.toUpperCase().split(/[|,\s]+/)) {
        if (!verbs.has(method)) throw new Error(`Unsupported HTTP method: ${method}`);
        const operations = paths[normalized] ??= {};
        operations[method.toLowerCase()] = {
          ...(typeof row.name === 'string' ? { summary: row.name } : {}),
          parameters: params, responses: { default: { description: 'Response not described by route inventory' } },
        };
      }
    }
  }
  return { openapi: '3.0.3', info: { title: 'Runtime route inventory', version: '1.0.0' }, paths };
}

export async function importRoutesCommand(file: string, format: string, output: string): Promise<number> {
  try {
    const input: unknown = JSON.parse(await readBoundedFile(file, 'config', CONFIG_FILE_BYTES));
    const document = routeInventoryToOpenApi(input, format);
    await fs.writeFile(resolveSafeOutputPath(output), JSON.stringify(document, null, 2) + '\n', { flag: 'wx' });
    console.log(`Wrote ${output}`);
    return 0;
  } catch (error) {
    console.error((error as Error).message);
    return 2;
  }
}
