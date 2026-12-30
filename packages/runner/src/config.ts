import path from 'node:path';
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { RunnerConfigSchema, checkExpiredSuppressions, readBoundedFile, CONFIG_FILE_BYTES, assertBoundedInput, type RunnerConfig } from '@mantis/core';

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const d: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + (a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1),
      );
    }
  }
  return d[m][n];
}

const VALID_KEYS_BY_PATH: Record<string, string[]> = {
  root: [
    '$schema',
    'baseUrl',
    'auth',
    'server',
    'skip',
    'allowedEffects',
    'pathParamSamples',
    'bodyOverrides',
    'binaryFiles',
    'binarySamples',
    'parameterSamples',
    'limits',
    'allowRemote',
    'followRedirects',
    'probePaths',
    'suppressions',
    'public',
  ],
  limits: ['timeoutMs', 'maxResponseBytes', 'maxRequests', 'concurrency', 'retries'],
  auth: ['header', 'value', 'envVar'],
  server: ['autoStart', 'command', 'cwd', 'env', 'readyPath', 'timeoutMs'],
  suppressions: ['rule', 'endpoint', 'fingerprint', 'reason', 'expires'],
  public: ['endpoint', 'reason'],
};

function findClosestKey(actual: string, validKeys: string[]): string | null {
  let bestKey: string | null = null;
  let bestDist = Infinity;
  for (const k of validKeys) {
    const dist = levenshtein(actual, k);
    if (dist < bestDist) {
      bestDist = dist;
      bestKey = k;
    }
  }
  if (bestKey && (bestDist <= 4 || bestDist / Math.max(actual.length, bestKey.length) <= 0.55)) {
    return bestKey;
  }
  return null;
}

/**
 * Validates a raw configuration object against RunnerConfigSchema.
 * Produces clear, human-readable error messages pointing to specific invalid fields.
 * Fails loudly on expired suppressions.
 */
export function validateConfig(raw: unknown): RunnerConfig {
  assertBoundedInput(raw);
  const result = RunnerConfigSchema.safeParse(raw);
  if (!result.success) {
    const formattedErrors = result.error.issues
      .map((issue) => {
        const field = issue.path.length > 0 ? issue.path.join('.') : 'root';
        if (issue.code === 'unrecognized_keys') {
          const pathKey = issue.path.length > 0 ? String(issue.path[0]) : 'root';
          const validKeys = VALID_KEYS_BY_PATH[pathKey] ?? VALID_KEYS_BY_PATH['root'];
          const parts = issue.keys.map((k) => {
            const closest = findClosestKey(k, validKeys);
            return closest
              ? `Unrecognized key "${k}" (did you mean "${closest}"?)`
              : `Unrecognized key "${k}"`;
          });
          return `  - ${field}: ${parts.join(', ')}`;
        }
        return `  - ${field}: ${issue.message}`;
      })
      .join('\n');
    throw new Error(`Invalid runner configuration:\n${formattedErrors}`);
  }

  const config = result.data;

  // Check for expired suppressions and fail loudly
  if (config.suppressions && config.suppressions.length > 0) {
    const { expired } = checkExpiredSuppressions(config.suppressions);
    if (expired.length > 0) {
      const expiredDetails = expired
        .map((s) => {
          const target = s.fingerprint ?? s.rule ?? s.endpoint ?? 'suppression';
          return `  - ${target} (expired on ${s.expires}): "${s.reason}"`;
        })
        .join('\n');
      throw new Error(
        `Invalid runner configuration: Expired suppression(s) detected:\n${expiredDetails}\nExpired suppressions fail loudly and must be renewed or removed from configuration.`,
      );
    }
  }

  return config;
}

/**
 * Loads and validates a mantis.config.json file.
 * Automatically resolves environment variables for auth secrets.
 */
export async function loadConfig(
  configPath?: string,
  env: Record<string, string | undefined> = process.env
): Promise<RunnerConfig> {
  const resolvedPath = path.resolve(configPath ?? 'mantis.config.json');

  let rawContent: string;
  try {
    rawContent = await readBoundedFile(resolvedPath, 'config', CONFIG_FILE_BYTES);
  } catch (err: unknown) {
    const nodeErr = err as NodeJS.ErrnoException;
    if (nodeErr.code === 'ENOENT') {
      throw new Error(`Configuration file does not exist: "${resolvedPath}"`);
    }
    throw new Error(`Failed to read configuration file "${resolvedPath}": ${nodeErr.message}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawContent);
  } catch (err: unknown) {
    throw new Error(`Failed to parse configuration file "${resolvedPath}": malformed JSON (${(err as Error).message})`);
  }

  const config = validateConfig(parsed);

  let totalBinaryBytes = 0;
  for (const [endpoint, fields] of Object.entries(config.binaryFiles ?? {})) {
    for (const [field, sample] of Object.entries(fields)) {
      const file = path.resolve(path.dirname(resolvedPath), sample.path);
      const handle = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > 1_048_576) throw new Error('Binary sample must be a regular file of at most 1 MiB');
        const buffer = Buffer.alloc(stat.size + 1);
        let bytesRead = 0;
        while (bytesRead < buffer.length) {
          const result = await handle.read(buffer, bytesRead, buffer.length - bytesRead, bytesRead);
          if (!result.bytesRead) break;
          bytesRead += result.bytesRead;
        }
        if (bytesRead !== stat.size) throw new Error('Binary sample changed while reading');
        totalBinaryBytes += bytesRead;
        if (totalBinaryBytes > 4_194_304) throw new Error('Binary samples exceed the 4 MiB total limit');
        config.binarySamples ??= {};
        (config.binarySamples[endpoint] ??= {})[field] = {
          base64: buffer.subarray(0, bytesRead).toString('base64'),
          filename: sample.filename ?? path.basename(file),
          contentType: sample.contentType,
        };
      } finally { await handle.close(); }
    }
  }

  // Resolve secret from environment variable if configured
  if (config.auth?.envVar) {
    const secretValue = env[config.auth.envVar];
    if (!secretValue) {
      throw new Error(
        `Config specifies auth.envVar "${config.auth.envVar}", but this environment variable is not defined.`
      );
    }
    config.auth.value = secretValue;
  }

  return config;
}
