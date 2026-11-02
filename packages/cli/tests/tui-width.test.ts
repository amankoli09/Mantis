import { describe, it, expect } from 'vitest';
import { stringWidth, stripAnsi, truncateWidth, padWidth } from '../src/tui/width.js';

describe('TUI Width Engine', () => {
  describe('stripAnsi', () => {
    it('removes ANSI color and style escapes', () => {
      const input = '\x1b[32m\x1b[1mHello World\x1b[0m';
      expect(stripAnsi(input)).toBe('Hello World');
    });

    it('returns plain text unmodified', () => {
      expect(stripAnsi('plain text 123')).toBe('plain text 123');
    });
  });

  describe('stringWidth', () => {
    it('calculates width of standard ASCII characters', () => {
      expect(stringWidth('hello')).toBe(5);
      expect(stringWidth('1234567890')).toBe(10);
      expect(stringWidth('')).toBe(0);
    });

    it('ignores ANSI escape codes in width calculation', () => {
      const styled = '\x1b[32m\x1b[1mMantis\x1b[0m';
      expect(stringWidth(styled)).toBe(6);
    });

    it('counts CJK characters as 2 columns each', () => {
      expect(stringWidth('你好')).toBe(4);
      expect(stringWidth('한국어')).toBe(6);
      expect(stringWidth('東京')).toBe(4);
    });

    it('counts standard emoji as 2 columns each', () => {
      expect(stringWidth('🚀')).toBe(2);
      expect(stringWidth('🔍')).toBe(2);
      expect(stringWidth('📌')).toBe(2);
    });

    it('handles combining marks with 0 width', () => {
      // e with acute accent as combining character: e + \u0301
      const combining = 'e\u0301';
      expect(stringWidth(combining)).toBe(1);
    });
  });

  describe('truncateWidth', () => {
    it('does not truncate strings already within maxWidth', () => {
      expect(truncateWidth('hello', 10)).toBe('hello');
    });

    it('truncates standard ASCII strings with default ellipsis', () => {
      expect(truncateWidth('hello world', 8)).toBe('hello w…');
      expect(stringWidth(truncateWidth('hello world', 8))).toBeLessThanOrEqual(8);
    });

    it('truncates CJK and emoji strings without splitting wide characters', () => {
      const cjk = '你好世界こんにちは';
      const truncated = truncateWidth(cjk, 7);
      expect(stringWidth(truncated)).toBeLessThanOrEqual(7);
      expect(truncated.endsWith('…')).toBe(true);
    });

    it('preserves ANSI escape sequences during truncation and closes active styles', () => {
      const colored = '\x1b[32mVery Long Green String That Must Be Truncated\x1b[0m';
      const truncated = truncateWidth(colored, 12);
      expect(stringWidth(truncated)).toBeLessThanOrEqual(12);
      expect(stripAnsi(truncated).endsWith('…')).toBe(true);
    });
  });

  describe('padWidth', () => {
    it('pads string on right to target width', () => {
      const padded = padWidth('Mantis', 10, 'left');
      expect(padded).toBe('Mantis    ');
      expect(stringWidth(padded)).toBe(10);
    });

    it('pads string on left to target width', () => {
      const padded = padWidth('42', 6, 'right');
      expect(padded).toBe('    42');
      expect(stringWidth(padded)).toBe(6);
    });

    it('pads with ANSI escapes accurately', () => {
      const styled = '\x1b[32mOK\x1b[0m';
      const padded = padWidth(styled, 6, 'left');
      expect(stringWidth(padded)).toBe(6);
    });

    it('pads wide CJK characters accurately', () => {
      const cjk = '你好';
      const padded = padWidth(cjk, 6, 'left');
      expect(padded).toBe('你好  ');
      expect(stringWidth(padded)).toBe(6);
    });
  });
});

