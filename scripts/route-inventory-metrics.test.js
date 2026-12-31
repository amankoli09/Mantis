import { describe, expect, it } from 'vitest';
import { compareRouteInventory } from './route-inventory-metrics.mjs';

describe('independent route inventory metrics', () => {
  it('reports missing and extra routes for a complete scope', () => {
    expect(compareRouteInventory(['GET /a', 'GET /b'], ['GET /a', 'POST /c'], true)).toEqual({
      expected: 2, detected: 2, matched: 1, missing: ['GET /b'], extra: ['POST /c'],
      recall: 0.5, precision: 0.5,
    });
  });

  it('does not classify unlabeled routes as false positives in a partial scope', () => {
    const result = compareRouteInventory(['GET /a'], ['GET /a', 'GET /unknown'], false);
    expect(result).toMatchObject({ recall: 1, precision: null, extra: [] });
  });

  it('deduplicates IDs and handles empty inventories without dividing by zero', () => {
    expect(compareRouteInventory([], [], true)).toMatchObject({ recall: null, precision: null });
    expect(compareRouteInventory(['GET /a', 'GET /a'], ['GET /a', 'GET /a'], true))
      .toMatchObject({ expected: 1, detected: 1, matched: 1, recall: 1, precision: 1 });
  });
});
