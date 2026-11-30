import { describe, expect, it } from 'vitest';
import { parseSource } from '../src/index.js';

describe('parseSource', () => {
  it('preserves Python source and reports structural parse errors without evaluation', () => {
    const parsed = parseSource('python', 'def route():\n    return (\n');
    expect(parsed.lines).toEqual(['def route():', '    return (', '']);
    expect(parsed.errors[0]).toMatchObject({ line: 2, reason: 'unclosed (' });
  });
});
