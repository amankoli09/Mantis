import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { FastApiAdapter } from '../src/index.js';
import { detectFastApi, discoverFastApiEntries } from '../src/detection.js';

describe('FastAPI detection', () => {
  it('detects a FastAPI fixture', async () => {
    const root = path.resolve('../..', 'fixtures/fastapi/detection');
    expect(await new FastApiAdapter().detect(root)).toBe(true);
  });

  it('detects FastAPI from requirements.txt', async () => {
    const root = path.resolve('../..', 'fixtures/fastapi/detection');
    expect(await detectFastApi(root)).toBe(true);
  });

  it('returns false for empty or unrelated directories', async () => {
    const root = path.resolve('../core');
    expect(await detectFastApi(root)).toBe(false);
  });

  it('discovers multiple FastAPI instances', async () => {
    const files = [
      {
        file: 'main.py',
        source: 'app = FastAPI()\nadmin_app = FastAPI()\n',
        lines: ['app = FastAPI()', 'admin_app = FastAPI()'],
      },
    ];
    const entries = await discoverFastApiEntries('/dummy', files);
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.appName)).toEqual(['app', 'admin_app']);
  });
});
