import crypto from 'node:crypto';
import os from 'node:os';
import type { Finding, FindingEvidence } from '../schema/test-engine.js';
import type { Diagnostic } from '../schema/diagnostics.js';

/**
 * Deterministically canonicalizes a JSON-compatible value by recursively sorting object keys.
 * Preserves arrays as-is and safely handles nested structures.
 */
export function canonicalizeJsonValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalizeJsonValue);
  }
  const sortedObj: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    sortedObj[key] = canonicalizeJsonValue((value as Record<string, unknown>)[key]);
  }
  return sortedObj;
}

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

  // If path is demonstrably inside an extracted git-ref temporary directory under the system temp directory
  // (e.g. /tmp/mantis-git-ref-XXXXXX/src/routes.js, /private/tmp/mantis-git-ref-XXXXXX/src/routes.js,
  // or /var/folders/.../mantis-git-ref-XXXXXX/src/routes.js), extract only the repository-relative portion.
  // Do not match legitimate project subdirectories like "src/tests/fixtures/mantis-git-ref-mock/test.js"
  // or unrelated files that merely contain that substring.
  const tempDirPrefix = os.tmpdir().replace(/\\/g, '/').replace(/\/$/, '');
  const gitRefTempRegex = new RegExp(
    `^(?:${tempDirPrefix}|(?:\\/private)?(?:\\/tmp|\\/var\\/tmp|\\/var\\/folders))\\/mantis-git-ref-[^/]+\\/(.+)$`
  );
  const gitRefMatch = normalized.match(gitRefTempRegex);
  if (gitRefMatch) {
    normalized = gitRefMatch[1];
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
    ? JSON.stringify(canonicalizeJsonValue(diagnostic.details))
    : messageWithoutLineNumbers;

  const canonical = `${diagnostic.code}::${relFile}::${detailsPayload}`;
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}

/**
 * Computes a stable fingerprint string for a Diff Risk Flag (M3-01 / M3-03).
 * Shares the deterministic normalization rules of AST diagnostics:
 * 1. code: risk code (e.g., 'MT-D001', 'MT-D003')
 * 2. normalizedFile: relative file path (without line numbers)
 * 3. detailsPayload: endpointId + normalized message or details (without line numbers)
 */
export function computeDiffRiskFingerprint(
  flag: {
    code: string;
    endpointId: string;
    message: string;
    source?: { file: string; line: number };
    details?: Record<string, unknown>;
  },
  baseDir?: string,
): string {
  const relFile = normalizeRelativeFilePath(flag.source?.file, baseDir);
  const messageWithoutLineNumbers = flag.message
    .replace(/(:\d+)(:\d+)?(?=\b|\)|$)/g, '')
    .trim();

  const detailsPayload = flag.details
    ? JSON.stringify(canonicalizeJsonValue(flag.details))
    : `${flag.endpointId}::${messageWithoutLineNumbers}`;

  const canonical = `${flag.code}::${relFile}::${detailsPayload}`;
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}
