/**
 * Zero-dependency width-aware string utility for terminal rendering.
 * Properly calculates character column display width (CJK/emoji = 2, combining = 0),
 * strips/preserves ANSI escape sequences, and safely truncates/pads without cutting escapes.
 */

// Comprehensive ANSI escape code regex
// eslint-disable-next-line no-control-regex
const ANSI_REGEX = /\x1b\[[0-9;?]*[a-zA-Z]/g;

/**
 * Removes ANSI escape sequences from a string.
 */
export function stripAnsi(str: string): string {
  return str.replace(ANSI_REGEX, '');
}

/**
 * Checks whether a Unicode code point is a combining character (0 columns).
 */
function isCombining(code: number): boolean {
  return (
    (code >= 0x0300 && code <= 0x036f) || // Combining Diacritical Marks
    (code >= 0x1ab0 && code <= 0x1aff) || // Combining Diacritical Marks Extended
    (code >= 0x1dc0 && code <= 0x1dff) || // Combining Diacritical Marks Supplement
    (code >= 0x20d0 && code <= 0x20ff) || // Combining Diacritical Marks for Symbols
    (code >= 0xfe20 && code <= 0xfe2f)    // Combining Half Marks
  );
}

/**
 * Checks whether a Unicode code point is wide (CJK full-width or emoji: 2 columns).
 */
function isWideCodePoint(code: number): boolean {
  if (code < 0x1100) return false;

  return (
    (code >= 0x1100 && code <= 0x115f) || // Hangul Jamo
    (code >= 0x2329 && code <= 0x232a) || // Angle brackets
    (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) || // CJK Radicals, Kanji, Kana
    (code >= 0xac00 && code <= 0xd7a3) || // Hangul Syllables
    (code >= 0xf900 && code <= 0xfaff) || // CJK Compatibility Ideographs
    (code >= 0xfe10 && code <= 0xfe19) || // Vertical forms
    (code >= 0xfe30 && code <= 0xfe6f) || // CJK Compatibility Forms
    (code >= 0xff00 && code <= 0xff60) || // Fullwidth Forms
    (code >= 0xffe0 && code <= 0xffe6) || // Fullwidth Symbols
    (code >= 0x1f300 && code <= 0x1f9ff) || // Miscellaneous Symbols and Pictographs, Emoji
    (code >= 0x2600 && code <= 0x27bf) || // Miscellaneous Symbols / Dingbats
    (code >= 0x20000 && code <= 0x2fffd) || // CJK Unified Ideographs Extension B, C, D, E, F
    (code >= 0x30000 && code <= 0x3fffd)    // CJK Unified Ideographs Extension G
  );
}

/**
 * Calculates visual display width of a string in terminal columns.
 */
export function stringWidth(str: string): number {
  if (!str) return 0;
  const clean = stripAnsi(str);
  let width = 0;

  for (let i = 0; i < clean.length; i++) {
    const code = clean.codePointAt(i)!;
    // Advance index if surrogate pair
    if (code > 0xffff) {
      i++;
    }

    if (isCombining(code)) {
      continue;
    }

    width += isWideCodePoint(code) ? 2 : 1;
  }

  return width;
}

/**
 * Truncates a string to fit within maxWidth terminal columns, appending an ellipsis if truncated.
 * Preserves ANSI escape sequences without slicing codes in half.
 */
export function truncateWidth(str: string, maxWidth: number, ellipsis = '…'): string {
  const currentWidth = stringWidth(str);
  if (currentWidth <= maxWidth) {
    return str;
  }

  const ellipsisW = stringWidth(ellipsis);
  const targetWidth = Math.max(0, maxWidth - ellipsisW);

  let visibleWidth = 0;
  let result = '';
  let i = 0;

  while (i < str.length) {
    // Check if at start of ANSI escape sequence
    if (str[i] === '\x1b' && str[i + 1] === '[') {
      // eslint-disable-next-line no-control-regex
      const match = str.slice(i).match(/^(\x1b\[[0-9;?]*[a-zA-Z])/);
      if (match) {
        result += match[1];
        i += match[1]!.length;
        continue;
      }
    }

    const code = str.codePointAt(i)!;
    const charLen = code > 0xffff ? 2 : 1;
    const char = str.slice(i, i + charLen);

    if (isCombining(code)) {
      result += char;
      i += charLen;
      continue;
    }

    const charW = isWideCodePoint(code) ? 2 : 1;
    if (visibleWidth + charW > targetWidth) {
      break;
    }

    visibleWidth += charW;
    result += char;
    i += charLen;
  }

  // Ensure active color codes are reset after truncation only if input had ANSI
  const hasAnsi = str.includes('\x1b[');
  return result + ellipsis + (hasAnsi ? '\x1b[0m' : '');
}

/**
 * Pads a string to a fixed visual column width.
 */
export function padWidth(
  str: string,
  targetWidth: number,
  align: 'left' | 'right' | 'center' = 'left',
  padChar = ' ',
): string {
  const currentWidth = stringWidth(str);
  if (currentWidth >= targetWidth) {
    return str;
  }

  const padCount = targetWidth - currentWidth;
  if (align === 'right') {
    return padChar.repeat(padCount) + str;
  }
  if (align === 'center') {
    const leftPad = Math.floor(padCount / 2);
    const rightPad = padCount - leftPad;
    return padChar.repeat(leftPad) + str + padChar.repeat(rightPad);
  }
  return str + padChar.repeat(padCount);
}
