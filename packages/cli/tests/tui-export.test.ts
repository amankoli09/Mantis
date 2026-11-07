import { describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportRunReport } from '../src/tui/export.js';

describe('TUI report export', () => {
  it('uses the supplied report formatter and never overwrites an existing report', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mantis-export-'));
    try {
      await fs.writeFile(path.join(root, 'mantis-report.html'), 'existing');
      const formatter = vi.fn(() => 'generated report');
      const result = await exportRunReport(root, 'html', {} as never, formatter);
      expect(result).toBe(path.join(await fs.realpath(root), 'mantis-report-1.html'));
      expect(formatter).toHaveBeenCalledOnce();
      expect(await fs.readFile(path.join(root, 'mantis-report.html'), 'utf8')).toBe('existing');
      expect(await fs.readFile(result, 'utf8')).toBe('generated report');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
