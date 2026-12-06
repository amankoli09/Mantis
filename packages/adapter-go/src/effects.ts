import type { Effect, EffectEvidence } from '@mantis/core';
import type { GoFunc } from './types.js';

export interface EffectResult {
  effect: Effect;
  effectEvidence?: EffectEvidence;
}

export function extractHandlerEffect(
  fn: GoFunc | undefined,
  filePath: string,
  routeLine: number,
): EffectResult {
  if (!fn) return { effect: 'unknown' };
  const body = fn.bodyText;

  if (/\b(?:Delete|Remove|Destroy|Unlink|Drop|Purge)\s*\(/.test(body)) {
    return {
      effect: 'destructive',
      effectEvidence: {
        filePath,
        line: routeLine,
        signal: 'handler:destructive-call',
      },
    };
  }

  if (/\b(?:Create|Insert|Update|Save|Commit|Publish|Send)\s*\(/.test(body)) {
    return {
      effect: 'write',
      effectEvidence: {
        filePath,
        line: routeLine,
        signal: 'handler:write-call',
      },
    };
  }

  if (/\b(?:Find|Query|Get|Read|Select|Fetch|Scan|List)\s*\(/.test(body)) {
    return {
      effect: 'read',
      effectEvidence: {
        filePath,
        line: routeLine,
        signal: 'handler:read-call',
      },
    };
  }

  return { effect: 'unknown' };
}
