import { describe, expect, it } from 'vitest';
import { extractMiddlewareFromWrapper, resolveMiddlewareChain, NO_AUTH_DETAILS } from '../src/auth.js';

describe('auth', () => {
  it('extracts middleware and auth evidence from net/http wrapper expression', () => {
    const res = extractMiddlewareFromWrapper('auth(http.HandlerFunc(handler))', 'main.go', 9);
    expect(res.auth.type).toBe('custom');
    expect(res.auth.details).toBe('auth middleware wrapper detected');
    expect(res.auth.evidence).toEqual({
      filePath: 'main.go',
      line: 9,
      signal: 'middleware:auth-wrapper',
    });
    expect(res.middleware).toHaveLength(1);
    expect(res.middleware[0]).toEqual(expect.objectContaining({ name: 'auth' }));
  });

  it('detects JWT auth type for jwt-named middleware', () => {
    const res = resolveMiddlewareChain(['jwtAuth'], 'main.go', 12);
    expect(res.auth.type).toBe('bearer');
    expect(res.middleware).toHaveLength(1);
  });

  it('provides fixed wording when no auth is present', () => {
    const res = resolveMiddlewareChain(['logger', 'cors'], 'main.go', 15);
    expect(res.auth.type).toBe('unknown');
    expect(res.auth.details).toBe(NO_AUTH_DETAILS);
  });
});
