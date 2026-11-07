import { describe, expect, it, vi } from 'vitest';
import { createRunConfig, preflightTarget } from '../src/tui/run-project.js';

describe('TUI run setup', () => {
  it('uses safe in-memory defaults for a project without a configuration file', async () => {
    const config = await createRunConfig('/a/nonexistent/mantis-project', 'http://localhost:3000');
    expect(config.allowedEffects).toEqual(['read']);
    expect(config.allowRemote).toBe(false);
    expect(config.pathParamSamples).toEqual({ id: '1', userId: '1' });
  });

  it('does not let a successful preflight bypass the host guard', async () => {
    const check = vi.fn(async () => ({ ok: true, url: 'http://example.com' }));
    const result = await preflightTarget('http://example.com', check);
    expect(result.ok).toBe(false);
    expect(check).not.toHaveBeenCalled();
  });
});
