import { describe, expect, it } from 'vitest';
import { assertBoundedInput } from '../src/input-bounds.js';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readBoundedFile } from '../src/bounded-file.js';
import { MAX_COLLECTION_SIZE, MAX_INPUT_DEPTH } from '../src/input-limits.js';
import { loadAllPins, loadPin } from '../src/pins/io.js';
import { mkdir, open } from 'node:fs/promises';
import { validateModel } from '../src/schema/model.js';
import { validateReport } from '../src/schema/test-engine.js';
import { parseBaseline } from '../src/baseline/schema.js';

describe('external input bounds', () => {
  it('rejects oversized arrays before schema validation', () => {
    expect(() => assertBoundedInput({ nested: new Array(MAX_COLLECTION_SIZE + 1).fill(null) })).toThrow(/collection.*large/i);
  });

  it('rejects oversized records before schema validation', () => {
    const record = Object.fromEntries(Array.from({ length: MAX_COLLECTION_SIZE + 1 }, (_, i) => [String(i), i]));
    expect(() => assertBoundedInput(record)).toThrow(/collection.*large/i);
  });

  it('rejects oversized sets before schema validation', () => {
    expect(() => assertBoundedInput(new Set(Array.from({ length: MAX_COLLECTION_SIZE + 1 }, (_, i) => i)))).toThrow(/collection.*large/i);
  });

  it('allows shared non-cyclic objects', () => {
    const shared = { value: 1 };
    expect(() => assertBoundedInput([shared, shared])).not.toThrow();
  });

  it('rejects excessively nested input without overflowing the stack', () => {
    let value: unknown = null;
    for (let i = 0; i <= MAX_INPUT_DEPTH; i++) value = { nested: value };
    expect(() => assertBoundedInput(value)).toThrow(/nesting/i);
  });

  it('accepts ordinary nested values', () => {
    expect(() => assertBoundedInput({ routes: [{ path: '/health' }] })).not.toThrow();
  });

  it('rejects oversized API model collections before Zod validation', () => {
    expect(() => validateModel({ endpoints: new Array(MAX_COLLECTION_SIZE + 1).fill(null) })).toThrow(/collection.*large/i);
  });

  it('rejects oversized report collections before Zod validation', () => {
    expect(() => validateReport({ findings: new Array(MAX_COLLECTION_SIZE + 1).fill(null) })).toThrow(/collection.*large/i);
  });

  it('rejects oversized baseline collections before Zod validation', () => {
    const json = JSON.stringify({ findings: new Array(MAX_COLLECTION_SIZE + 1).fill(null) });
    expect(() => parseBaseline(json)).toThrow(/collection.*large/i);
  });
});

describe('pin file limits', () => {
  it('reports oversized explicit and discovered pins', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mantis-pins-'));
    try {
      const pinDir = path.join(dir, '.mantis', 'pins');
      await mkdir(pinDir, { recursive: true });
      const file = path.join(pinDir, 'large.json');
      const handle = await open(file, 'w');
      await handle.truncate(1024 * 1024 + 1);
      await handle.close();
      await expect(loadPin(file)).rejects.toThrow(/pin file too large.*1048576/i);
      await expect(loadAllPins(dir)).rejects.toThrow(/pin file too large.*1048576/i);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('bounded file reads', () => {
  it.each(['config', 'session', 'pin', 'baseline'])('rejects an oversized %s before parsing', async (kind) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'mantis-bound-'));
    try {
      const file = path.join(dir, `${kind}.json`);
      await writeFile(file, 'x'.repeat(33));
      await expect(readBoundedFile(file, kind, 32)).rejects.toThrow(`${kind} file too large`);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
