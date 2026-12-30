import path from 'node:path';
import { realpath } from 'node:fs/promises';
import { parse } from 'yaml';
import { openApiToModel, readBoundedFile, assertBoundedInput, resolveSpecLocation, CONFIG_FILE_BYTES, type ApiModel } from '@mantis/core';

async function readRemoteSpec(location: string): Promise<string> {
  const url = new URL(location);
  const allowed = (process.env.MANTIS_SPEC_ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (!allowed.includes(url.origin)) throw new Error(`Remote OpenAPI reference origin is not allowed: ${url.origin}`);
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!response.ok || !response.body) throw new Error(`Cannot read remote OpenAPI reference: HTTP ${response.status}`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > CONFIG_FILE_BYTES) throw new Error('Remote OpenAPI reference exceeds size limit');
      chunks.push(part.value);
    }
  } finally { await reader.cancel(); }
  return Buffer.concat(chunks).toString('utf8');
}

export async function loadSpecModel(file: string): Promise<ApiModel> {
  const absolute = await realpath(path.resolve(file));
  const content = await readBoundedFile(absolute, 'config', CONFIG_FILE_BYTES);
  const root = path.dirname(absolute);
  const documents: Record<string, unknown> = {};
  const seen = new Set([absolute]);
  async function loadReferences(value: unknown, current: string): Promise<void> {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (key === '$ref' && typeof child === 'string') {
        const location = child.split('#')[0];
        if (!location) continue;
        const target = resolveSpecLocation(location, current);
        const remote = target.startsWith('https://');
        const actual = remote ? target : await realpath(target);
        if (!remote) {
          const relative = path.relative(root, actual);
          if (relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) {
            throw new Error(`OpenAPI reference escapes the spec directory: ${child}`);
          }
          if (target !== actual) throw new Error(`OpenAPI reference through symlinks is unsupported: ${child}`);
        }
        if (seen.has(actual)) continue;
        if (seen.size >= 100) throw new Error('OpenAPI document exceeds the 100 file reference limit');
        seen.add(actual);
        const source = remote ? await readRemoteSpec(actual) : await readBoundedFile(actual, 'config', CONFIG_FILE_BYTES);
        const data = parse(source, { maxAliasCount: 0 });
        assertBoundedInput(data);
        documents[actual] = data;
        await loadReferences(data, actual);
      } else await loadReferences(child, current);
    }
  }
  const parsed = parse(content, { maxAliasCount: 0 });
  assertBoundedInput(parsed);
  await loadReferences(parsed, absolute);
  return openApiToModel(content, absolute, root, documents);
}
