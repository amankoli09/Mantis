import { mkdir, mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { scanCommand } from '../src/commands/scan.js';
import { baselinePruneCommand } from '../src/commands/baseline.js';
import { reportCommand } from '../src/commands/report.js';
import { extractFindingsFromSource, pinListCommand } from '../src/commands/pin.js';

describe('discovered input limits', () => {
  it('rejects an oversized pin source before parsing it', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-pin-source-'));
    try {
      const file = path.join(root, 'session.json');
      const handle = await open(file, 'w');
      try {
        await handle.truncate(100 * 1024 * 1024 + 1);
      } finally {
        await handle.close();
      }
      await expect(extractFindingsFromSource(file)).rejects.toThrow(/file too large.*104857600/i);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('exits 2 and names an oversized discovered baseline', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-baseline-'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { express: '4' } }));
      await writeFile(path.join(root, 'app.js'), "const express = require('express'); const app = express(); app.get('/', (req, res) => res.send('ok'));\n");
      const dir = path.join(root, '.mantis');
      await mkdir(dir);
      const file = path.join(dir, 'baseline.json');
      const handle = await open(file, 'w');
      await handle.truncate(10 * 1024 * 1024 + 1);
      await handle.close();
      expect(await scanCommand(root, {})).toBe(2);
      expect(error.mock.calls.flat().join(' ')).toMatch(/baseline file too large.*10485760/i);
    } finally {
      error.mockRestore();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('exits 2 and names an oversized explicit baseline', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-baseline-'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const file = path.join(root, 'baseline.json');
      const handle = await open(file, 'w');
      await handle.truncate(10 * 1024 * 1024 + 1);
      await handle.close();
      expect(await baselinePruneCommand(root, { file })).toBe(2);
      expect(error.mock.calls.flat().join(' ')).toMatch(/baseline file too large.*10485760/i);
    } finally {
      error.mockRestore();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('exits 2 and names an oversized explicit report or session', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-report-'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const file = path.join(root, 'session.json');
      const handle = await open(file, 'w');
      await handle.truncate(100 * 1024 * 1024 + 1);
      await handle.close();
      expect(await reportCommand(file)).toBe(2);
      expect(error.mock.calls.flat().join(' ')).toMatch(/file too large.*104857600/i);
    } finally {
      error.mockRestore();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('exits 2 and names an oversized discovered pin', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'mantis-pin-'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const dir = path.join(root, '.mantis', 'pins');
      await mkdir(dir, { recursive: true });
      const handle = await open(path.join(dir, 'large.json'), 'w');
      await handle.truncate(1024 * 1024 + 1);
      await handle.close();
      expect(await pinListCommand(root)).toBe(2);
      expect(error.mock.calls.flat().join(' ')).toMatch(/pin file too large.*1048576/i);
    } finally {
      error.mockRestore();
      await rm(root, { recursive: true, force: true });
    }
  });
});
