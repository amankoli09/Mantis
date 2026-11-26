import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { FastApiAdapter } from '../src/index.js';

describe('FastAPI detection', () => {
  it('detects a FastAPI fixture', async () => {
    const root = path.resolve('../..', 'fixtures/fastapi/detection');
    expect(await new FastApiAdapter().detect(root)).toBe(true);
  });
});
