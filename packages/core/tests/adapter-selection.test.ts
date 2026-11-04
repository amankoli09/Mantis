import { describe, expect, it, vi } from 'vitest';
import { selectFrameworkAdapter, type FrameworkAdapter } from '../src/adapter/index.js';

function adapter(name: string, matches: boolean): FrameworkAdapter {
  return { name, detect: vi.fn().mockResolvedValue(matches), scan: vi.fn() };
}

describe('framework adapter selection', () => {
  it('selects the single detected framework', async () => {
    const express = adapter('express', true);
    const fastapi = adapter('fastapi', false);
    expect(await selectFrameworkAdapter([express, fastapi], '/project')).toEqual({
      status: 'selected', adapter: express,
    });
    expect(fastapi.detect).toHaveBeenCalledWith('/project');
  });

  it('reports no matches and ambiguous matches explicitly', async () => {
    expect(await selectFrameworkAdapter([adapter('express', false)], '/project')).toEqual({ status: 'not-found' });
    expect(await selectFrameworkAdapter([adapter('flask', true), adapter('fastapi', true)], '/project')).toEqual({
      status: 'ambiguous', names: ['fastapi', 'flask'],
    });
  });

  it('honors an explicit selection and reports unknown names', async () => {
    const fastapi = adapter('fastapi', false);
    expect(await selectFrameworkAdapter([fastapi], '/project', 'fastapi')).toEqual({ status: 'selected', adapter: fastapi });
    expect(fastapi.detect).not.toHaveBeenCalled();
    expect(await selectFrameworkAdapter([fastapi], '/project', 'django')).toEqual({ status: 'unknown-adapter', name: 'django' });
  });

  it('rejects duplicate names and propagates detection errors', async () => {
    await expect(selectFrameworkAdapter([adapter('x', true), adapter('x', false)], '/project')).rejects.toThrow('unique');
    const broken = adapter('broken', false);
    vi.mocked(broken.detect).mockRejectedValue(new Error('unreadable project'));
    await expect(selectFrameworkAdapter([broken], '/project')).rejects.toThrow('unreadable project');
  });
});
