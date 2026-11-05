import { describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createGuardedLookup, preflightCheck, validateBaseUrl } from '../src/safety.js';
import { executeRequest } from '../src/http-client.js';

const limits = { timeoutMs: 1000, maxResponseBytes: 1024, maxRequests: 1, concurrency: 1, retries: 0 };
type Address = { address: string; family: number };
const resolver = (records: Address[]) => async () => records;

describe('connection DNS guard', () => {
  it('rejects a public answer after an earlier loopback answer', async () => {
    let call = 0;
    const lookup = createGuardedLookup(async () => ++call === 1 ? [{ address: '127.0.0.1', family: 4 }] : [{ address: '203.0.113.1', family: 4 }]);
    await expect(lookup('test.localhost')).resolves.toEqual([{ address: '127.0.0.1', family: 4 }]);
    await expect(lookup('test.localhost')).rejects.toThrow(/non-local/i);
  });
  it.each([
    ['mixed answers', [{ address: '127.0.0.1', family: 4 }, { address: '203.0.113.1', family: 4 }]],
    ['IPv4-mapped IPv6', [{ address: '::ffff:127.0.0.1', family: 6 }]],
    ['empty answers', []],
  ])('refuses %s', async (_name, records) => {
    await expect(createGuardedLookup(resolver(records))('test.localhost')).rejects.toThrow();
  });
  it('rejects a rebound public address during preflight without connecting', async () => {
    const lookup = vi.fn().mockResolvedValueOnce([{ address: '127.0.0.1', family: 4 }]).mockResolvedValueOnce([{ address: '203.0.113.1', family: 4 }]);
    await expect(createGuardedLookup(lookup)('test.localhost')).resolves.toHaveLength(1);
    const result = await preflightCheck('http://test.localhost:1234', 50, { lookup });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/non-local/);
  });
  it('accepts canonical loopback literals and rejects mapped and unspecified literals', () => {
    expect(validateBaseUrl('http://127.2.3.4:1234').hostname).toBe('127.2.3.4');
    expect(validateBaseUrl('http://[::1]:1234').hostname).toBe('[::1]');
    expect(() => validateBaseUrl('http://[::ffff:127.0.0.1]:1234')).toThrow();
    expect(() => validateBaseUrl('http://0.0.0.0:1234')).toThrow();
  });
  it('connects through injected lookup and preserves the Host header', async () => {
    let host = '';
    const server = http.createServer((req, res) => { host = req.headers.host ?? ''; res.end('ok'); });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      const lookup = vi.fn(resolver([{ address: '127.0.0.1', family: 4 }]));
      const result = await executeRequest({ plan: { endpointId: 'GET /', method: 'GET', url: `http://test.localhost:${port}/`, headers: {}, effect: 'read' }, limits, lookup });
      expect(result.response?.status).toBe(200);
      expect(host).toBe(`test.localhost:${port}`);
      expect(lookup).toHaveBeenCalledWith('test.localhost');
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
  it('preserves the original hostname in TLS SNI', async () => {
    const key = fs.readFileSync(new URL('./fixtures/test-localhost-key.pem', import.meta.url));
    const cert = fs.readFileSync(new URL('./fixtures/test-localhost-cert.pem', import.meta.url));
    const context = tls.createSecureContext({ key, cert });
    let servername = '';
    const server = https.createServer({ key, cert, SNICallback(name, callback) { servername = name; callback(null, context); } }, (_req, res) => res.end('ok'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      const plan = { endpointId: 'GET /', method: 'GET' as const, url: `https://test.localhost:${port}/`, headers: {}, effect: 'read' as const };
      const result = await executeRequest({ plan, limits, lookup: resolver([{ address: '127.0.0.1', family: 4 }]) });
      expect(servername).toBe('test.localhost');
      expect(result.error?.kind).toBe('tls');
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
  it('never connects to a public address after a safe DNS response', async () => {
    const lookup = vi.fn().mockResolvedValueOnce([{ address: '127.0.0.1', family: 4 }]).mockResolvedValueOnce([{ address: '203.0.113.1', family: 4 }]);
    let requests = 0;
    const server = http.createServer((_req, res) => { requests++; res.end('ok'); });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      const plan = { endpointId: 'GET /', method: 'GET' as const, url: `http://test.localhost:${port}/`, headers: {}, effect: 'read' as const };
      expect((await executeRequest({ plan, limits, lookup })).response?.status).toBe(200);
      expect((await executeRequest({ plan, limits, lookup })).error?.message).toMatch(/non-local/);
      expect(requests).toBe(1);
      expect(lookup).toHaveBeenCalledTimes(2);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
  it('connects to a validated loopback IP literal', async () => {
    const server = http.createServer((_req, res) => res.end('ok'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      const plan = { endpointId: 'GET /', method: 'GET' as const, url: `http://127.0.0.1:${port}/`, headers: {}, effect: 'read' as const };
      expect((await executeRequest({ plan, limits })).response?.status).toBe(200);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
  it('does not resolve or follow a redirect to another hostname', async () => {
    const server = http.createServer((_req, res) => { res.writeHead(302, { location: 'http://other.localhost/' }); res.end(); });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const port = (server.address() as AddressInfo).port;
      const lookup = vi.fn(resolver([{ address: '127.0.0.1', family: 4 }]));
      const plan = { endpointId: 'GET /', method: 'GET' as const, url: `http://test.localhost:${port}/`, headers: {}, effect: 'read' as const };
      const result = await executeRequest({ plan, limits, lookup, followRedirects: true });
      expect(result.response?.status).toBe(302);
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(lookup).toHaveBeenCalledWith('test.localhost');
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
