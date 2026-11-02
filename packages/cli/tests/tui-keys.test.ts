import { describe, it, expect } from 'vitest';
import { parseKeySequence } from '../src/tui/keys.js';

describe('TUI Key Sequence Parser', () => {
  it('parses arrow keys accurately', () => {
    expect(parseKeySequence(Buffer.from('\x1b[A'))).toBe('up');
    expect(parseKeySequence(Buffer.from('\x1b[B'))).toBe('down');
    expect(parseKeySequence(Buffer.from('\x1b[C'))).toBe('right');
    expect(parseKeySequence(Buffer.from('\x1b[D'))).toBe('left');
  });

  it('parses Enter and Return', () => {
    expect(parseKeySequence(Buffer.from('\r'))).toBe('enter');
    expect(parseKeySequence(Buffer.from('\n'))).toBe('enter');
  });

  it('parses Escape', () => {
    expect(parseKeySequence(Buffer.from('\x1b'))).toBe('escape');
  });

  it('parses Tab', () => {
    expect(parseKeySequence(Buffer.from('\t'))).toBe('tab');
  });

  it('parses Ctrl+C as interrupt', () => {
    expect(parseKeySequence(Buffer.from('\x03'))).toBe('ctrl-c');
  });

  it('parses printable single characters', () => {
    expect(parseKeySequence(Buffer.from('q'))).toBe('q');
    expect(parseKeySequence(Buffer.from('f'))).toBe('f');
    expect(parseKeySequence(Buffer.from('t'))).toBe('t');
    expect(parseKeySequence(Buffer.from('?'))).toBe('?');
  });
});
