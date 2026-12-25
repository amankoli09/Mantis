import { describe, it, expect } from 'vitest';
import { checkPinSafety } from '../src/pins/evaluator.js';
import type { Endpoint } from '../src/schema/endpoint.js';

const endpoint: Endpoint = {
  id: 'GET /health',
  method: 'GET',
  path: '/health',
  effect: 'read',
  confidence: 'confirmed',
  auth: { type: 'unknown' },
  params: [],
  responses: [],
  middleware: [],
  provenance: {
    kind: 'literal',
    filePath: 'app.ts',
    line: 1,
  },
};

describe('Regression pin safety boundaries', () => {
  it('permits confirmed read-only endpoints', () => {
    expect(checkPinSafety(endpoint).allowed).toBe(true);
  });

  it('rejects unknown mutation effects', () => {
    expect(checkPinSafety({
      ...endpoint,
      effect: 'unknown',
    }).allowed).toBe(false);
  });

  it('rejects unknown effects even with mutation permissions', () => {
    expect(checkPinSafety({
      ...endpoint,
      effect: 'unknown',
    }, {
      allowWrite: true,
      allowDestructive: true,
    }).allowed).toBe(false);
  });

  it('rejects uncertain endpoints', () => {
    expect(checkPinSafety({
      ...endpoint,
      confidence: 'uncertain',
      confidenceReason: 'MT-R005',
    }).allowed).toBe(false);
  });

  it('rejects uncertain endpoints even with mutation permissions', () => {
    expect(checkPinSafety({
      ...endpoint,
      confidence: 'uncertain',
      confidenceReason: 'MT-R005',
    }, {
      allowWrite: true,
      allowDestructive: true,
    }).allowed).toBe(false);
  });

  it('preserves write restrictions', () => {
    const route: Endpoint = {
      ...endpoint,
      id: 'POST /users',
      method: 'POST',
      path: '/users',
      effect: 'write',
    };

    expect(checkPinSafety(route).allowed).toBe(false);

    expect(checkPinSafety(route, {
      allowWrite: true,
    }).allowed).toBe(true);
  });

  it('preserves destructive restrictions', () => {
    const route: Endpoint = {
      ...endpoint,
      id: 'DELETE /users',
      method: 'DELETE',
      path: '/users',
      effect: 'destructive',
    };

    expect(checkPinSafety(route).allowed).toBe(false);

    expect(checkPinSafety(route, {
      allowDestructive: true,
    }).allowed).toBe(true);
  });
});
