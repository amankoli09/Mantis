/**
 * Zero-dependency terminal key sequence parser.
 */

export type KeyAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'enter'
  | 'escape'
  | 'tab'
  | 'ctrl-c'
  | 'q'
  | 'f'
  | 't'
  | '?'
  | string;

export function parseKeySequence(buf: Buffer | string): KeyAction {
  const str = typeof buf === 'string' ? buf : buf.toString('utf-8');

  // Control keys
  if (str === '\x03') return 'ctrl-c';
  if (str === '\r' || str === '\n') return 'enter';
  if (str === '\t') return 'tab';
  if (str === '\x1b') return 'escape';

  // Arrow keys (ANSI CSI)
  if (str === '\x1b[A') return 'up';
  if (str === '\x1b[B') return 'down';
  if (str === '\x1b[C') return 'right';
  if (str === '\x1b[D') return 'left';

  // Printable single characters
  if (str === 'q' || str === 'Q') return 'q';
  if (str === 'f' || str === 'F') return 'f';
  if (str === 't' || str === 'T') return 't';
  if (str === '?') return '?';

  return str;
}

