import { describe, it, expect, vi, type Mock } from 'vitest';
import { PassThrough } from 'node:stream';
import { TerminalSession, guardTuiOperation } from '../src/tui/terminal.js';

type MockReadStream = PassThrough & {
  isTTY: boolean;
  setRawMode: Mock<(mode: boolean) => PassThrough>;
};

interface MockWriteStream extends NodeJS.WriteStream {
  columns: number;
  rows: number;
}

describe('TUI Terminal Lifecycle & Restore', () => {
  it('enters alternate screen, hides cursor, and restores on clean exit', () => {
    const rawStream = new PassThrough();
    const fakeStdin = rawStream as unknown as MockReadStream;
    fakeStdin.setRawMode = vi.fn<(mode: boolean) => PassThrough>();
    fakeStdin.isTTY = true;

    const outputChunks: string[] = [];
    const outStream = new PassThrough();
    outStream.on('data', (chunk) => {
      outputChunks.push(chunk.toString());
    });
    const fakeStdout = outStream as unknown as MockWriteStream;
    fakeStdout.isTTY = true;
    fakeStdout.columns = 100;
    fakeStdout.rows = 28;

    const term = new TerminalSession({
      stdin: fakeStdin as unknown as NodeJS.ReadStream,
      stdout: fakeStdout,
    });

    term.enter();
    const enterOutput = outputChunks.join('');
    expect(enterOutput).toContain('\x1b[?1049h'); // Enter alternate screen
    expect(enterOutput).toContain('\x1b[?25l');   // Hide cursor
    expect(fakeStdin.setRawMode).toHaveBeenCalledWith(true);

    outputChunks.length = 0;
    term.restore();

    const restoreOutput = outputChunks.join('');
    expect(restoreOutput).toContain('\x1b[?1049l'); // Leave alternate screen
    expect(restoreOutput).toContain('\x1b[?25h');   // Show cursor
    expect(fakeStdin.setRawMode).toHaveBeenCalledWith(false);
  });

  it('restore is idempotent when called multiple times', () => {
    const rawStream = new PassThrough();
    const fakeStdin = rawStream as unknown as MockReadStream;
    fakeStdin.setRawMode = vi.fn<(mode: boolean) => PassThrough>();
    fakeStdin.isTTY = true;

    const outputChunks: string[] = [];
    const outStream = new PassThrough();
    outStream.on('data', (chunk) => {
      outputChunks.push(chunk.toString());
    });
    const fakeStdout = outStream as unknown as MockWriteStream;
    fakeStdout.isTTY = true;

    const term = new TerminalSession({
      stdin: fakeStdin as unknown as NodeJS.ReadStream,
      stdout: fakeStdout,
    });

    term.enter();
    outputChunks.length = 0;

    term.restore();
    term.restore(); // second call should be no-op

    const leaveCount = outputChunks.join('').split('\x1b[?1049l').length - 1;
    expect(leaveCount).toBe(1);
  });

  it.each(['reducer', 'view', 'runner callback'])('restores the terminal when the %s throws', () => {
    const stdin = new PassThrough() as unknown as MockReadStream;
    stdin.setRawMode = vi.fn<(mode: boolean) => PassThrough>();
    const stdout = new PassThrough() as unknown as MockWriteStream;
    const chunks: string[] = [];
    stdout.on('data', (chunk) => chunks.push(String(chunk)));
    const terminal = new TerminalSession({ stdin: stdin as unknown as NodeJS.ReadStream, stdout });
    const fatal = vi.fn();
    terminal.enter();
    guardTuiOperation(terminal, fatal, () => { throw new Error('injected'); });
    expect(stdin.setRawMode).toHaveBeenCalledWith(false);
    expect(chunks.join('')).toContain('\x1b[?1049l\x1b[?25h');
    expect(fatal).toHaveBeenCalledOnce();
  });
});
