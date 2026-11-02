/**
 * Virtual screen diffing renderer.
 * Compares current frame with previous frame line-by-line and updates
 * only modified rows to eliminate terminal flickering.
 */

export class VirtualRenderer {
  private prevLines: string[] = [];
  private stdout: NodeJS.WriteStream;

  constructor(stdout?: NodeJS.WriteStream) {
    this.stdout = stdout ?? process.stdout;
  }

  render(nextLines: string[]): void {
    const isFirstRender = this.prevLines.length === 0;

    if (isFirstRender || this.prevLines.length !== nextLines.length) {
      // Clear entire screen and rewrite all lines
      this.stdout.write('\x1b[2J\x1b[1;1H');
      for (let i = 0; i < nextLines.length; i++) {
        const line = nextLines[i] ?? '';
        this.stdout.write(`\x1b[${i + 1};1H${line}`);
      }
    } else {
      // Diff line by line and rewrite only changed rows
      for (let i = 0; i < nextLines.length; i++) {
        const next = nextLines[i] ?? '';
        const prev = this.prevLines[i];
        if (next !== prev) {
          this.stdout.write(`\x1b[${i + 1};1H${line(next)}`);
        }
      }
    }

    this.prevLines = [...nextLines];
  }

  invalidate(): void {
    this.prevLines = [];
  }
}

function line(content: string): string {
  return `${content}\x1b[K`; // Clear to end of line
}

