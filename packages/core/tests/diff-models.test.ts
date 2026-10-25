import { describe, it, expect } from 'vitest';
import {
  diffModels,
  type ApiModel,
  DIFF_RISK_REGISTRY,
} from '../src/index.js';

describe('diffModels (API Model Comparison)', () => {
  const baseModel: ApiModel = {
    modelVersion: '1.2.0',
    project: {
      root: '/app',
      framework: 'express',
      language: 'javascript',
      name: 'test-app',
    },
    endpoints: [
      {
        id: 'GET /api/users',
        method: 'GET',
        path: '/api/users',
        auth: { type: 'bearer' },
        effect: 'read',
        confidence: 'confirmed',
        confidenceReason: null,
        params: [
          { name: 'limit', in: 'query', required: false },
        ],
        responses: [],
        middleware: ['authenticate'],
        provenance: { kind: 'literal', filePath: 'routes/users.js', line: 10 },
      },
      {
        id: 'POST /api/users',
        method: 'POST',
        path: '/api/users',
        auth: { type: 'bearer' },
        effect: 'write',
        confidence: 'confirmed',
        confidenceReason: null,
        params: [
          { name: 'email', in: 'body', required: true },
        ],
        responses: [],
        middleware: ['authenticate'],
        provenance: { kind: 'literal', filePath: 'routes/users.js', line: 25 },
      },
      {
        id: 'DELETE /api/users/:id',
        method: 'DELETE',
        path: '/api/users/:id',
        auth: { type: 'bearer' },
        effect: 'destructive',
        confidence: 'confirmed',
        confidenceReason: null,
        params: [
          { name: 'id', in: 'path', required: true },
        ],
        responses: [],
        middleware: ['authenticate'],
        provenance: { kind: 'literal', filePath: 'routes/users.js', line: 40 },
      },
    ],
    diagnostics: [],
  };

  it('detects zero changes when models are identical', () => {
    const diff = diffModels(baseModel, baseModel);

    expect(diff.summary.added).toBe(0);
    expect(diff.summary.removed).toBe(0);
    expect(diff.summary.modified).toBe(0);
    expect(diff.summary.breaking).toBe(0);
    expect(diff.summary.security).toBe(0);
    expect(diff.summary.reliability).toBe(0);
    expect(diff.riskFlags).toHaveLength(0);
  });

  it('strictly ignores provenance-only line number and formatting changes', () => {
    const headModel: ApiModel = {
      ...baseModel,
      endpoints: baseModel.endpoints.map((ep, idx) => ({
        ...ep,
        provenance: {
          ...ep.provenance,
          line: ep.provenance.line + 50 + idx * 10,
          column: 5,
        },
      })),
    };

    const diff = diffModels(baseModel, headModel);

    expect(diff.summary.added).toBe(0);
    expect(diff.summary.removed).toBe(0);
    expect(diff.summary.modified).toBe(0);
    expect(diff.riskFlags).toHaveLength(0);
  });

  it('detects added and removed endpoints with MT-D001 breaking change flag', () => {
    const headModel: ApiModel = {
      ...baseModel,
      endpoints: [
        // Kept GET /api/users
        baseModel.endpoints[0],
        // Removed POST /api/users
        // Removed DELETE /api/users/:id
        // Added GET /api/items
        {
          id: 'GET /api/items',
          method: 'GET',
          path: '/api/items',
          auth: { type: 'none' },
          effect: 'read',
          confidence: 'confirmed',
          confidenceReason: null,
          params: [],
          responses: [],
          middleware: [],
          provenance: { kind: 'literal', filePath: 'routes/items.js', line: 5 },
        },
      ],
    };

    const diff = diffModels(baseModel, headModel);

    expect(diff.summary.added).toBe(1);
    expect(diff.addedEndpoints[0].id).toBe('GET /api/items');

    expect(diff.summary.removed).toBe(2);
    expect(diff.removedEndpoints.map((e) => e.id)).toContain('POST /api/users');
    expect(diff.removedEndpoints.map((e) => e.id)).toContain('DELETE /api/users/:id');

    // MT-D001 should flag both removed endpoints as breaking
    expect(diff.summary.breaking).toBe(2);
    const breakingCodes = diff.riskFlags.map((r) => r.code);
    expect(breakingCodes).toEqual(['MT-D001', 'MT-D001']);
  });

  it('detects MT-D002 when existing parameter becomes required or new required parameter added', () => {
    const headModel: ApiModel = {
      ...baseModel,
      endpoints: [
        {
          ...baseModel.endpoints[0],
          // limit parameter became required: true (was false in base)
          // also added new required query parameter 'role'
          params: [
            { name: 'limit', in: 'query', required: true },
            { name: 'role', in: 'query', required: true },
          ],
        },
        baseModel.endpoints[1],
        baseModel.endpoints[2],
      ],
    };

    const diff = diffModels(baseModel, headModel);

    expect(diff.summary.modified).toBe(1);
    const flags = diff.riskFlags.filter((r) => r.code === 'MT-D002');
    expect(flags).toHaveLength(2);
    expect(flags[0].category).toBe('breaking');
    expect(flags[0].severity).toBe('error');
    expect(diff.summary.breaking).toBe(2);
  });

  describe('MT-D003 Authentication Relaxation Precision', () => {
    it('flags MT-D003 when authenticated endpoint explicitly becomes unauthenticated (none)', () => {
      const headModel: ApiModel = {
        ...baseModel,
        endpoints: [
          {
            ...baseModel.endpoints[0],
            auth: { type: 'none' }, // was bearer
          },
          baseModel.endpoints[1],
          baseModel.endpoints[2],
        ],
      };

      const diff = diffModels(baseModel, headModel);

      expect(diff.summary.modified).toBe(1);
      const authFlags = diff.riskFlags.filter((r) => r.code === 'MT-D003');
      expect(authFlags).toHaveLength(1);
      expect(authFlags[0].category).toBe('security');
      expect(authFlags[0].severity).toBe('error');
      expect(authFlags[0].message).toContain('Authentication relaxed');
      expect(diff.summary.security).toBe(1);
    });

    it('does NOT flag MT-D003 when head auth is unknown (scanner unresolved)', () => {
      const headModel: ApiModel = {
        ...baseModel,
        endpoints: [
          {
            ...baseModel.endpoints[0],
            auth: { type: 'unknown' }, // scanner could not determine
          },
          baseModel.endpoints[1],
          baseModel.endpoints[2],
        ],
      };

      const diff = diffModels(baseModel, headModel);

      // It is reported as modified due to auth type change, but NOT flagged as MT-D003 security risk
      expect(diff.summary.modified).toBe(1);
      const authFlags = diff.riskFlags.filter((r) => r.code === 'MT-D003');
      expect(authFlags).toHaveLength(0);
      expect(diff.summary.security).toBe(0);
    });

    it('does NOT flag MT-D003 when base auth was unknown or unauthenticated', () => {
      const unauthenticatedBase: ApiModel = {
        ...baseModel,
        endpoints: [
          {
            ...baseModel.endpoints[0],
            auth: { type: 'unknown' },
          },
          {
            ...baseModel.endpoints[1],
            auth: { type: 'none' },
          },
        ],
      };

      const headModel: ApiModel = {
        ...unauthenticatedBase,
        endpoints: [
          {
            ...unauthenticatedBase.endpoints[0],
            auth: { type: 'none' }, // unknown -> none is not a confirmed relaxation
          },
          {
            ...unauthenticatedBase.endpoints[1],
            auth: { type: 'none' },
          },
        ],
      };

      const diff = diffModels(unauthenticatedBase, headModel);

      const authFlags = diff.riskFlags.filter((r) => r.code === 'MT-D003');
      expect(authFlags).toHaveLength(0);
      expect(diff.summary.security).toBe(0);
    });

    it('does NOT flag MT-D003 when auth transitions between authenticated types (e.g. bearer -> apiKey)', () => {
      const headModel: ApiModel = {
        ...baseModel,
        endpoints: [
          {
            ...baseModel.endpoints[0],
            auth: { type: 'apiKey' }, // was bearer
          },
          baseModel.endpoints[1],
          baseModel.endpoints[2],
        ],
      };

      const diff = diffModels(baseModel, headModel);

      expect(diff.summary.modified).toBe(1);
      const authFlags = diff.riskFlags.filter((r) => r.code === 'MT-D003');
      expect(authFlags).toHaveLength(0);
      expect(diff.summary.security).toBe(0);
    });
  });

  it('detects MT-D004 when effect is escalated (e.g. read -> write or write -> destructive)', () => {
    const headModel: ApiModel = {
      ...baseModel,
      endpoints: [
        {
          ...baseModel.endpoints[0],
          effect: 'destructive', // was read
        },
        baseModel.endpoints[1],
        baseModel.endpoints[2],
      ],
    };

    const diff = diffModels(baseModel, headModel);

    expect(diff.summary.modified).toBe(1);
    const effectFlags = diff.riskFlags.filter((r) => r.code === 'MT-D004');
    expect(effectFlags).toHaveLength(1);
    expect(effectFlags[0].category).toBe('security');
    expect(effectFlags[0].severity).toBe('warning');
    expect(diff.summary.security).toBe(1);
  });

  it('detects MT-D005 when confidence is degraded (confirmed -> uncertain)', () => {
    const headModel: ApiModel = {
      ...baseModel,
      endpoints: [
        {
          ...baseModel.endpoints[0],
          confidence: 'uncertain',
          confidenceReason: 'MT-R003',
        },
        baseModel.endpoints[1],
        baseModel.endpoints[2],
      ],
    };

    const diff = diffModels(baseModel, headModel);

    expect(diff.summary.modified).toBe(1);
    const confFlags = diff.riskFlags.filter((r) => r.code === 'MT-D005');
    expect(confFlags).toHaveLength(1);
    expect(confFlags[0].category).toBe('reliability');
    expect(confFlags[0].severity).toBe('warning');
    expect(diff.summary.reliability).toBe(1);
  });

  it('produces identical deterministic risk flags and serialized output regardless of input endpoint order', () => {
    // Construct base and head with multiple risk flags across different endpoints
    const headA: ApiModel = {
      ...baseModel,
      endpoints: [
        // Endpoint 0: MT-D003 (auth relaxed)
        {
          ...baseModel.endpoints[0],
          auth: { type: 'none' },
        },
        // Endpoint 1: MT-D004 (effect escalated)
        {
          ...baseModel.endpoints[1],
          effect: 'destructive',
        },
        // Endpoint 2: MT-D005 (confidence degraded)
        {
          ...baseModel.endpoints[2],
          confidence: 'uncertain',
          confidenceReason: 'MT-R003',
        },
      ],
    };

    // headB has the exact same endpoints in reverse order
    const headB: ApiModel = {
      ...headA,
      endpoints: [headA.endpoints[2], headA.endpoints[0], headA.endpoints[1]],
    };

    // baseB has the base endpoints in reverse order
    const baseB: ApiModel = {
      ...baseModel,
      endpoints: [baseModel.endpoints[2], baseModel.endpoints[1], baseModel.endpoints[0]],
    };

    const diffA = diffModels(baseModel, headA);
    const diffB = diffModels(baseB, headB);

    // Risk flag arrays must be identical in content and order
    expect(diffA.riskFlags).toEqual(diffB.riskFlags);
    expect(diffA.riskFlags.map((r) => r.code)).toEqual(['MT-D003', 'MT-D004', 'MT-D005']);

    // Serialized output must be completely identical
    expect(JSON.stringify(diffA)).toBe(JSON.stringify(diffB));
  });

  it('tracks added and resolved diagnostics', () => {
    const headModel: ApiModel = {
      ...baseModel,
      diagnostics: [
        {
          code: 'MT-R002',
          severity: 'warning',
          message: 'Could not resolve mount path',
          file: 'routes/users.js',
          line: 12,
        },
      ],
    };

    const diff = diffModels(baseModel, headModel);
    expect(diff.addedDiagnostics).toHaveLength(1);
    expect(diff.resolvedDiagnostics).toHaveLength(0);

    const reverseDiff = diffModels(headModel, baseModel);
    expect(reverseDiff.addedDiagnostics).toHaveLength(0);
    expect(reverseDiff.resolvedDiagnostics).toHaveLength(1);
  });

  it('verifies DIFF_RISK_REGISTRY contains complete specifications for MT-D001 through MT-D005', () => {
    expect(DIFF_RISK_REGISTRY['MT-D001'].category).toBe('breaking');
    expect(DIFF_RISK_REGISTRY['MT-D002'].category).toBe('breaking');
    expect(DIFF_RISK_REGISTRY['MT-D003'].category).toBe('security');
    expect(DIFF_RISK_REGISTRY['MT-D004'].category).toBe('security');
    expect(DIFF_RISK_REGISTRY['MT-D005'].category).toBe('reliability');
  });
});
