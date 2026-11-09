import { describe, expect, it, vi } from 'vitest';
import { ensureBenchmarkRepo } from '../../../scripts/benchmark-checkout.js';

describe('benchmark checkout', () => {
  const truth = { name: 'sample', url: 'https://example.com/sample.git', commit: 'a'.repeat(40) };

  it('checks out and verifies the pinned commit for a new clone', async () => {
    const git = vi.fn((args: string[]) => args.length ? truth.commit + '\n' : '');
    await ensureBenchmarkRepo(truth, '/tmp/benchmarks', { exists: async () => false, mkdir: async () => {}, git });
    expect(git.mock.calls.map(([args]) => args[0])).toEqual(['clone', '-C', '-C']);
    expect(git.mock.calls[1]?.[0]).toContain(truth.commit);
    expect(git.mock.calls[2]?.[0]).toContain('HEAD');
  });

  it('refuses to change an existing dirty checkout', async () => {
    const git = vi.fn((args: string[]) => args.includes('status') ? '?? local.js\n' : truth.url + '\n');
    await expect(ensureBenchmarkRepo(truth, '/tmp/benchmarks', { exists: async () => true, mkdir: async () => {}, git })).rejects.toThrow('uncommitted or ignored files');
    expect(git.mock.calls.some(([args]) => args.includes('checkout'))).toBe(false);
  });

  it('rejects a checkout whose origin does not match the truth file', async () => {
    const git = vi.fn(() => 'https://example.com/other.git\n');
    await expect(ensureBenchmarkRepo(truth, '/tmp/benchmarks', { exists: async () => true, mkdir: async () => {}, git })).rejects.toThrow('origin');
  });

  it('refuses an unverified checkout', async () => {
    const git = vi.fn(() => 'b'.repeat(40));
    await expect(ensureBenchmarkRepo(truth, '/tmp/benchmarks', { exists: async () => false, mkdir: async () => {}, git })).rejects.toThrow('does not match');
  });
});
