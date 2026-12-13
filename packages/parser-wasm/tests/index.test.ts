import { describe, expect, it } from 'vitest';
import { parseSource } from '../src/index.js';

describe('parseSource', () => {
  it('preserves Python source and reports structural parse errors without evaluation', async () => {
    const src = 'def route():\n    return (\n';
    const parsed = await parseSource('python', 'app.py', src);
    expect(parsed.source).toBe(src);
    expect(parsed.errors.length).toBeGreaterThan(0);
  });
});
