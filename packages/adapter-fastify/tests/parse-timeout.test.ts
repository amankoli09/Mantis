import { EventEmitter } from 'node:events';
import type { Worker } from 'node:worker_threads';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseBounded, ParserTimeoutError } from '../src/bounded-parser.js';

class IdleWorker extends EventEmitter {
  terminate = vi.fn(async () => 0);
}
afterEach(() => { vi.useRealTimers(); });
describe('bounded Fastify parser', () => {
  it('terminates an unresponsive parser worker and reports a timeout', async () => {
    vi.useFakeTimers();
    const worker = new IdleWorker();
    const result = parseBounded('const x = 1;', {timeoutMs:100, createWorker:()=>worker as unknown as Worker});
    const assertion = expect(result).rejects.toBeInstanceOf(ParserTimeoutError);
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
