/**
 * Terminal session controller.
 * Enters alternate screen and raw mode, hides cursor, and guarantees
 * unconditional, idempotent terminal restoration on EVERY exit path.
 */

export interface TerminalSessionOptions {
  stdin?: NodeJS.ReadStream;
  stdout?: NodeJS.WriteStream;
  onInterrupt?: () => void;
  onFatal?: (error: unknown) => void;
}

export class TerminalSession {
  private stdin: NodeJS.ReadStream;
  private stdout: NodeJS.WriteStream;
  private entered = false;
  private onInterrupt?: () => void;
  private onFatal?: (error: unknown) => void;
  private signalHandlers: Array<{
    event: NodeJS.Signals | 'exit' | 'uncaughtException' | 'unhandledRejection';
    fn: (...args: unknown[]) => void;
  }> = [];

  constructor(options: TerminalSessionOptions = {}) {
    this.stdin = options.stdin ?? process.stdin;
    this.stdout = options.stdout ?? process.stdout;
    this.onInterrupt = options.onInterrupt;
    this.onFatal = options.onFatal;
  }

  enter(): void {
    if (this.entered) return;
    this.entered = true;

    // Switch to alternate screen buffer and hide cursor
    this.stdout.write('\x1b[?1049h\x1b[?25l');

    // Put stdin in raw mode if supported
    if (typeof this.stdin.setRawMode === 'function') {
      this.stdin.setRawMode(true);
    }
    this.stdin.resume();

    // Register exit and crash traps
    this.registerTrap('SIGINT', () => {
      if (this.onInterrupt) { this.onInterrupt(); return; }
      this.restore();
      process.exit(130);
    });

    this.registerTrap('SIGTERM', () => {
      this.restore();
      process.exit(143);
    });

    this.registerTrap('SIGHUP', () => {
      this.restore();
      process.exit(129);
    });

    this.registerTrap('exit', () => {
      this.restore();
    });

    this.registerTrap('uncaughtException', (err: unknown) => {
      this.restore();
      if (this.onFatal) { this.onFatal(err); return; }
      console.error(err);
      process.exit(1);
    });

    this.registerTrap('unhandledRejection', (reason: unknown) => {
      this.restore();
      if (this.onFatal) { this.onFatal(reason); return; }
      console.error(reason);
      process.exit(1);
    });
  }

  private registerTrap(
    event: NodeJS.Signals | 'exit' | 'uncaughtException' | 'unhandledRejection',
    fn: (...args: unknown[]) => void
  ): void {
    process.on(event, fn);
    this.signalHandlers.push({ event, fn });
  }

  restore(): void {
    if (!this.entered) return;
    this.entered = false;

    // Remove process traps
    for (const { event, fn } of this.signalHandlers) {
      process.removeListener(event, fn);
    }
    this.signalHandlers = [];

    // Restore stdin
    if (typeof this.stdin.setRawMode === 'function') {
      try {
        this.stdin.setRawMode(false);
      } catch {
        // Ignore if already restored
      }
    }
    try {
      this.stdin.pause();
    } catch {
      // Ignore
    }

    // Leave alternate screen buffer and show cursor
    try {
      this.stdout.write('\x1b[?1049l\x1b[?25h');
    } catch {
      // Ignore
    }
  }

  isEntered(): boolean {
    return this.entered;
  }
}

export function guardTuiOperation(terminal: TerminalSession, onFatal: (error: unknown) => void, operation: () => void): void {
  try { operation(); } catch (error) { terminal.restore(); onFatal(error); }
}
