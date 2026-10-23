import type { Finding } from '../schema/test-engine.js';
import type { HttpMethod } from '../schema/endpoint.js';
import { computeFindingFingerprint } from '../baseline/fingerprint.js';
import type { RegressionPin, PinExpectedBehavior, PinnedRequest } from './types.js';

const SENSITIVE_KEY_REGEX = /(?:password|secret|token|api[_-]?key|auth|bearer|cookie|private)/i;

/**
 * Sanitizes headers for permanent version control storage.
 * Replaces live secrets, JWTs, and authorization credentials with references (e.g. {{AUTH_TOKEN}}).
 */
export function sanitizeHeadersForPin(headers?: Record<string, string>): Record<string, string> {
  if (!headers) return {};
  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const lowerKey = key.toLowerCase();
    if (lowerKey === 'authorization') {
      if (value.toLowerCase().startsWith('bearer ')) {
        sanitized[key] = 'Bearer {{AUTH_TOKEN}}';
      } else {
        sanitized[key] = '{{AUTH_HEADER}}';
      }
    } else if (lowerKey === 'cookie') {
      sanitized[key] = 'session={{SESSION_COOKIE}}';
    } else if (SENSITIVE_KEY_REGEX.test(lowerKey)) {
      sanitized[key] = '{{SECRET_REFERENCE}}';
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

/**
 * Recursively sanitizes any payload body so secrets never commit to pins.
 */
export function sanitizeBodyForPin(body: unknown): unknown {
  if (body === null || body === undefined) return body;
  if (typeof body === 'string') {
    // If string is JSON, parse, sanitize keys/values recursively, and re-stringify
    try {
      const parsed = JSON.parse(body);
      if (typeof parsed === 'object' && parsed !== null) {
        return JSON.stringify(sanitizeBodyForPin(parsed));
      }
    } catch {
      // not JSON
    }
    // Redact common secret patterns in raw string payloads
    return body.replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1{{AUTH_TOKEN}}');
  }
  if (Array.isArray(body)) {
    return body.map((item) => sanitizeBodyForPin(item));
  }
  if (typeof body === 'object') {
    const sanitizedObj: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
      if (SENSITIVE_KEY_REGEX.test(key) && typeof value === 'string') {
        sanitizedObj[key] = '{{SECRET_REFERENCE}}';
      } else {
        sanitizedObj[key] = sanitizeBodyForPin(value);
      }
    }
    return sanitizedObj;
  }
  return body;
}

/**
 * Derives the expected behavior assertion from a Finding's ruleId.
 */
export function deriveExpectedBehavior(finding: Finding): PinExpectedBehavior {
  switch (finding.ruleId) {
    case 'no-5xx-on-bad-input':
      return {
        ruleId: finding.ruleId,
        description: 'must not return 5xx',
        assertion: 'status-not-5xx',
      };
    case 'auth-enforced':
      return {
        ruleId: finding.ruleId,
        description: 'must require authentication (401 or 403)',
        assertion: 'status-auth-required',
      };
    case 'no-stack-trace-leak':
      return {
        ruleId: finding.ruleId,
        description: 'must not leak stack trace in response',
        assertion: 'no-stack-trace',
      };
    case 'no-sensitive-fields':
      return {
        ruleId: finding.ruleId,
        description: 'must not leak sensitive fields in response',
        assertion: 'no-sensitive-fields',
      };
    default:
      return {
        ruleId: finding.ruleId,
        description: `must not violate rule ${finding.ruleId}`,
        assertion: finding.ruleId,
      };
  }
}

/**
 * Creates a RegressionPin from an active Finding.
 * Guaranteed:
 * 1. Byte-stable schema.
 * 2. Secrets redacted to template references.
 * 3. 16-hex fingerprint matching computeFindingFingerprint.
 */
export function createPinFromFinding(
  finding: Finding,
  options?: { lastKnownState?: 'failing' | 'fixed' },
): RegressionPin {
  const fingerprint = computeFindingFingerprint(finding);

  // Extract path and query parameters from finding request excerpt
  let requestPath = finding.evidence.request.path || '/';
  const queryParams: Record<string, unknown> = {};

  const rawUrlOrPath = finding.evidence.request.path || '';
  try {
    const parsedUrl = new URL(
      rawUrlOrPath.startsWith('http://') || rawUrlOrPath.startsWith('https://')
        ? rawUrlOrPath
        : `http://localhost${rawUrlOrPath.startsWith('/') ? '' : '/'}${rawUrlOrPath}`,
    );
    requestPath = parsedUrl.pathname;
    parsedUrl.searchParams.forEach((val, key) => {
      queryParams[key] = val;
    });
  } catch {
    // Keep requestPath
  }

  let rawBody: unknown = finding.evidence.request.body;
  if (typeof rawBody === 'string') {
    try {
      rawBody = JSON.parse(rawBody);
    } catch {
      // Keep as string
    }
  }

  const pinnedRequest: PinnedRequest = {
    method: finding.evidence.request.method as HttpMethod,
    path: requestPath,
    headers: sanitizeHeadersForPin(finding.evidence.request.headers),
    query: queryParams,
    ...(rawBody !== undefined ? { body: sanitizeBodyForPin(rawBody) } : {}),
  };

  const expectedBehavior = deriveExpectedBehavior(finding);

  const rawReqBody = finding.evidence.request.body;
  const sanitizedReqBody =
    rawReqBody !== undefined
      ? typeof rawReqBody === 'string'
        ? (sanitizeBodyForPin(rawReqBody) as string)
        : JSON.stringify(sanitizeBodyForPin(rawReqBody))
      : undefined;

  return {
    version: 1,
    fingerprint,
    endpointId: finding.endpointId,
    request: pinnedRequest,
    expectedBehavior,
    originalEvidence: {
      request: {
        method: finding.evidence.request.method,
        path: requestPath,
        headers: sanitizeHeadersForPin(finding.evidence.request.headers),
        ...(sanitizedReqBody !== undefined ? { body: sanitizedReqBody } : {}),
      },
      response: {
        status: finding.evidence.response.status,
        headers: sanitizeHeadersForPin(finding.evidence.response.headers),
        ...(finding.evidence.response.bodySnippet
          ? { bodySnippet: finding.evidence.response.bodySnippet }
          : {}),
      },
    },
    source: {
      file: finding.source.file.replace(/\\/g, '/'),
      line: finding.source.line,
      ...(finding.source.fieldProvenance ? { fieldProvenance: finding.source.fieldProvenance } : {}),
    },
    lastKnownState: options?.lastKnownState ?? 'failing',
  };
}
