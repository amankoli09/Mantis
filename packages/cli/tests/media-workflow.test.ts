import { describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { runCli } from '../src/cli.js';

describe('non-JSON request workflow', () => {
  it('sends declared form and XML media to a local server with writes enabled', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-media-'));
    const received: Array<{ type: string; body: string }> = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        received.push({ type: String(req.headers['content-type'] ?? ''), body });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{}');
      });
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const paths = Object.fromEntries(['application/x-www-form-urlencoded', 'application/xml', 'multipart/form-data'].map((media, index) => [
        '/submit' + index, { post: { requestBody: { content: { [media]: { schema: {
          type: 'object', properties: { name: { type: 'string', enum: ['hello world'] } },
        } } } }, responses: { '200': { description: 'OK' } } } },
      ]));
      await fs.writeFile(path.join(dir, 'spec.json'), JSON.stringify({ openapi: '3.0.3', info: { title: 'Media', version: '1' }, paths }));
      await fs.writeFile(path.join(dir, 'mantis.config.json'), JSON.stringify({ baseUrl: base, allowedEffects: ['read', 'write'] }));
      const code = await runCli(['node', 'mantis', 'test', '--spec', path.join(dir, 'spec.json'), '--base-url', base, '--allow-write']);
      expect([0, 1]).toContain(code);
      expect(received.some(r => r.type === 'application/x-www-form-urlencoded' && r.body === 'name=hello+world')).toBe(true);
      expect(received.some(r => r.type === 'application/xml' && r.body === '<root><name>hello world</name></root>')).toBe(true);
      expect(received.some(r => r.type.startsWith('multipart/form-data; boundary=') && r.body.includes('hello world'))).toBe(true);
    } finally {
      log.mockRestore();
      await new Promise<void>(resolve => server.close(() => resolve()));
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
