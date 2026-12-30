import { describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { runCli } from '../src/cli.js';

describe('binary request workflow', () => {
  it('sends exact file bytes for multipart and octet streams without printing them', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-binary-'));
    const bytes = Buffer.from([0, 255, 128, 13, 10, 42, 254, 0]);
    const received: Array<{ type: string; body: Buffer }> = [];
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', chunk => chunks.push(Buffer.from(chunk)));
      req.on('end', () => {
        received.push({ type: String(req.headers['content-type']), body: Buffer.concat(chunks) });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{}');
      });
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      await fs.writeFile(path.join(dir, 'sample.bin'), bytes);
      const paths = Object.fromEntries(['multipart/form-data', 'application/octet-stream'].map((media, i) => [
        '/upload' + i, { post: { requestBody: { required: true, content: { [media]: { schema: i === 0
          ? { type: 'object', properties: { file: { type: 'string', format: 'binary' } } }
          : { type: 'string', format: 'binary' } } } }, responses: { '200': { description: 'OK' } } } },
      ]));
      await fs.writeFile(path.join(dir, 'spec.json'), JSON.stringify({ openapi: '3.0.3', info: { title: 'Binary', version: '1' }, paths }));
      await fs.writeFile(path.join(dir, 'mantis.config.json'), JSON.stringify({ baseUrl: base, allowedEffects: ['read', 'write'],
        binaryFiles: { 'POST /upload0': { file: { path: 'sample.bin' } }, 'POST /upload1': { body: { path: 'sample.bin' } } } }));
      const code = await runCli(['node', 'mantis', 'test', '--spec', path.join(dir, 'spec.json'), '--base-url', base, '--config', path.join(dir, 'mantis.config.json'), '--allow-write']);
      expect([0, 1]).toContain(code);
      expect(received.some(r => r.type === 'application/octet-stream' && r.body.equals(bytes))).toBe(true);
      expect(received.some(r => r.type.startsWith('multipart/form-data;') && r.body.includes(bytes))).toBe(true);
      expect(JSON.stringify(log.mock.calls)).not.toContain(bytes.toString('base64'));
    } finally {
      log.mockRestore();
      await new Promise<void>(resolve => server.close(() => resolve()));
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
