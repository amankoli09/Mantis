import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { loadSession } from '../src/recorder.js';

describe('external file limits', () => {
  it.each([
    ['config', 1024 * 1024, loadConfig],
    ['session', 100 * 1024 * 1024, loadSession],
  ])('reports the path and cap for an oversized %s file', async (kind, cap, load) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mantis-large-'));
    try {
      const file = path.join(dir, `${kind}.json`);
      const handle = await open(file, 'w');
      await handle.truncate(cap + 1);
      await handle.close();
      await expect(load(file)).rejects.toThrow(new RegExp(`${kind} file too large.*${cap}`, 'i'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
