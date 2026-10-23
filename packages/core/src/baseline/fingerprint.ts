import crypto from 'node:crypto';
import type { Finding, FindingEvidence } from '../schema/test-engine.js';
import type { Diagnostic } from '../schema/diagnostics.js';

/**
 * Normalizes body snippets (e.g. from stack traces or runtime error disclosures).
 * Strips machine-specific path prefixes, normalizes line endings, and replaces
 * line/column numbers so that moving unrelated lines does not alter the evidence hash.
 */
export function normalizeBodySnippet(snippet?: string): string {
  if (!snippet) return '';

  return snippet
    // Normalize line endings
    .replace(/\r\n/g, '\n')
    // Normalize line and column numbers in stack frames: ":42:15" -> ":<line>:<col>", ":42)" -> ":<line>)"
    .replace(/(:\d+)(:\d+)?(?=\b|\)|"|$)/g, ':<line>:<col>')
    // Normalize Windows backslashes in paths
    .replace(/\\/g, '/')
    // Normalize absolute paths: strip user home and temp directory prefixes
    .replace(/(?:\/[a-zA-Z0-9_.-]+)+(\/(?:packages|fixtures|src|routes|controllers|app|lib|node_modules)[^:\s"')]+)/g, '$1')
    .trim();
}

/**
 * Extracts pure URL path without query params, domain, or port.
 */
export function extractPathOnly(urlOrPath: string): string {
  try {
    if (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')) {
      const parsed = new URL(urlOrPath);
      return parsed.pathname;
    }
  } catch {
    // Fall back to string manipulation
  }
  return urlOrPath.split('?')[0] || urlOrPath;
}

/**
 * Extracts and sorts semantic headers (e.g., content-type).
 * Transient headers such as dates, cookies, auth tokens, or request IDs are excluded.
 */
function extractDeterministicHeaders(
  headers?: Record<string, string>,
): Record<string, string> | undefined {
  if (!headers) return undefined;
  const semantic: Record<string, string> = {};
  for (const [key, val] of Object.entries(headers)) {
    const lowerKey = key.toLowerCase();
    if (lowerKey === 'content-type') {
      semantic[lowerKey] = val.toLowerCase().trim();
    }
  }
  return Object.keys(semantic).length > 0 ? semantic : undefined;
}

/**
 * Computes a deterministic SHA-256 evidence hash for a finding's request and response.
 * Completely immune to line number drift and machine-specific file paths.
 */
export function computeEvidenceHash(evidence: FindingEvidence): string {
  const normalizedReqPath = extractPathOnly(evidence.request.path);
  const rawBody = evidence.request.body;
  const normalizedReqBody =
    typeof rawBody === 'string'
      ? rawBody.trim()
      : rawBody !== undefined && rawBody !== null
        ? JSON.stringify(rawBody)
        : '';
  const reqHeaders = extractDeterministicHeaders(evidence.request.headers);

  const resStatus = evidence.response?.status ?? null;
  const resHeaders = extractDeterministicHeaders(evidence.response?.headers);
  const normalizedResSnippet = normalizeBodySnippet(evidence.response?.bodySnippet);

  const canonicalEvidence = JSON.stringify({
    request: {
      body: normalizedReqBody,
      headers: reqHeaders,
      method: evidence.request.method.toUpperCase(),
      path: normalizedReqPath,
    },
    response: {
      bodySnippet: normalizedResSnippet,
      headers: resHeaders,
      status: resStatus,
    },
  });

  return crypto.createHash('sha256').update(canonicalEvidence).digest('hex').slice(0, 16);
}

/**
 * Computes a stable fingerprint string for a Finding.
 * Built from:
 * 1. ruleId: rule identifier (e.g., 'auth-enforced', 'no-stack-trace-leak')
 * 2. endpointId: endpoint HTTP identity (e.g., 'GET /api/users')
 * 3. evidenceHash: deterministic evidence hash
 *
 * MUST NOT depend on line numbers or absolute paths.
 */
export function computeFindingFingerprint(finding: Finding): string {
  const evidenceHash = computeEvidenceHash(finding.evidence);
  const canonicalString = `${finding.ruleId}::${finding.endpointId}::${evidenceHash}`;
  return crypto.createHash('sha256').update(canonicalString).digest('hex').slice(0, 16);
}

/**
 * Normalizes relative file paths (removes leading ./, converts \ to /).
 */
export function normalizeRelativeFilePath(filePath?: string, baseDir?: string): string {
  if (!filePath) return '';
  let normalized = filePath.replace(/\\/g, '/');
  if (baseDir) {
    const normalizedBase = baseDir.replace(/\\/g, '/').replace(/\/$/, '');
    if (normalized.startsWith(normalizedBase)) {
      normalized = normalized.slice(normalizedBase.length).replace(/^\//, '');
    }
  }
  return normalized.replace(/^\.\//, '');
}

/**
 * Computes a stable fingerprint string for an AST Diagnostic.
 * Built from:
 * 1. code: diagnostic code (e.g., 'MT-R003')
 * 2. normalizedFile: relative file path (without line numbers)
 * 3. detailsHash: hash of deterministic details or normalized message
 */
export function computeDiagnosticFingerprint(
  diagnostic: Diagnostic,
  baseDir?: string,
): string {
  const relFile = normalizeRelativeFilePath(diagnostic.file, baseDir);
  const messageWithoutLineNumbers = diagnostic.message
    .replace(/(:\d+)(:\d+)?(?=\b|\)|$)/g, '')
    .trim();

  const detailsPayload = diagnostic.details
    ? JSON.stringify(diagnostic.details, Object.keys(diagnostic.details).sort())
    : messageWithoutLineNumbers;

  const canonical = `${diagnostic.code}::${relFile}::${detailsPayload}`;
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}
