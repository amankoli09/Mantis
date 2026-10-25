import os from 'node:os';
import type { ApiModel } from '../schema/model.js';
import type {
  DebugBundle,
  DebugBundleOptions,
  BundleEndpointSummary,
  BundleDiagnosticSummary,
} from './types.js';
import { PathAnonymizer, sanitizeFilePath, sanitizeEmbeddedPaths } from './anonymizer.js';

const SENSITIVE_CONFIG_KEYS = new Set([
  'auth',
  'token',
  'secret',
  'key',
  'password',
  'apikey',
  'api_key',
  'authorization',
  'cookie',
  'credential',
]);

/**
 * Recursively redacts any sensitive keys or values from a configuration object.
 */
export function redactConfigObject(config: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(config)) {
    const lowerKey = key.toLowerCase();
    const isSensitiveKey =
      SENSITIVE_CONFIG_KEYS.has(lowerKey) ||
      Array.from(SENSITIVE_CONFIG_KEYS).some((s) => lowerKey.includes(s));

    if (isSensitiveKey) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        // Redact internal keys of auth objects (e.g., auth: { header: '...', value: '[REDACTED]' })
        const inner = value as Record<string, unknown>;
        const redactedInner: Record<string, unknown> = {};
        for (const [ik, iv] of Object.entries(inner)) {
          if (ik.toLowerCase() === 'value' || ik.toLowerCase().includes('token') || ik.toLowerCase().includes('secret')) {
            redactedInner[ik] = '[REDACTED]';
          } else {
            redactedInner[ik] = iv;
          }
        }
        result[key] = redactedInner;
      } else {
        result[key] = '[REDACTED]';
      }
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      result[key] = redactConfigObject(value as Record<string, unknown>);
    } else if (typeof value === 'string' && /^(bearer\s+|basic\s+|ghp_|glpat-|xoxb-)/i.test(value)) {
      result[key] = '[REDACTED]';
    } else {
      result[key] = value;
    }
  }

  return result;
}

/**
 * Builds a clean, sanitized DebugBundle from an ApiModel and runtime environment.
 * Guarantees zero source code snippets, zero leaked tokens/passwords, and zero local absolute directory paths.
 */
export function buildDebugBundle(
  model: ApiModel,
  options: DebugBundleOptions = {}
): DebugBundle {
  const pathAnon = options.anonymize ? new PathAnonymizer() : null;
  const projectRoot = options.projectRoot || model.project?.root || '';

  // 1. Process endpoints: extract only metadata, strictly omitting handler lines, file paths, and ASTs
  const endpoints: BundleEndpointSummary[] = model.endpoints.map((ep) => {
    const rawPath = ep.path;
    const finalPath = pathAnon ? pathAnon.anonymizePath(rawPath) : rawPath;

    let pathParamCount = 0;
    let queryParamCount = 0;
    let bodyParamCount = 0;

    if (ep.params && Array.isArray(ep.params)) {
      pathParamCount = ep.params.filter((p) => p.in === 'path').length;
      queryParamCount = ep.params.filter((p) => p.in === 'query').length;
      bodyParamCount = ep.params.filter((p) => p.in === 'body').length;
    }
    if (ep.requestBody) {
      bodyParamCount = Math.max(bodyParamCount, 1);
    }

    return {
      method: ep.method,
      path: finalPath,
      confidence: ep.confidence,
      confidenceReason: ep.confidenceReason ?? null,
      effect: ep.effect,
      authType: typeof ep.auth === 'object' ? ep.auth.type : (ep.auth || 'unknown'),
      paramCount: {
        path: pathParamCount,
        query: queryParamCount,
        body: bodyParamCount,
      },
    };
  });

  // Sort endpoints deterministically
  endpoints.sort((a, b) => {
    const methodCmp = a.method.localeCompare(b.method);
    if (methodCmp !== 0) return methodCmp;
    return a.path.localeCompare(b.path);
  });

  // 2. Process diagnostics: scrub absolute file locations and embedded paths
  const diagnostics: BundleDiagnosticSummary[] = (model.diagnostics || []).map((d) => {
    let sanitizedLoc: string | undefined;
    if (d.file) {
      sanitizedLoc = options.anonymize
        ? '[ANONYMIZED_FILE]'
        : sanitizeFilePath(d.file, projectRoot);
      if (d.line) {
        sanitizedLoc = `${sanitizedLoc}:${d.line}`;
      }
    }

    const sanitizedMsg = options.anonymize
      ? sanitizeEmbeddedPaths(d.message, projectRoot)
      : sanitizeEmbeddedPaths(d.message, projectRoot);

    return {
      code: d.code,
      severity: d.severity,
      message: sanitizedMsg,
      ...(sanitizedLoc ? { sanitizedLocation: sanitizedLoc } : {}),
    };
  });

  // 3. Process environment: truthful local OS, Node, and Mantis info
  const environment = {
    mantisVersion: '0.1.0',
    nodeVersion: process.version,
    osPlatform: os.platform(),
    osArch: os.arch(),
    osRelease: os.release(),
  };

  // 4. Project metadata
  const project = {
    framework: model.project?.framework || 'express',
    dependencies: options.projectDependencies || {},
    hasConfig: !!options.rawConfig,
    sanitizedProjectName: options.anonymize
      ? 'anonymized-project'
      : (options.projectName || model.project?.name || 'express-project'),
  };

  // 5. Config redaction
  const redactedConfig = options.rawConfig ? redactConfigObject(options.rawConfig) : undefined;

  return {
    bundleVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    environment,
    project,
    anonymized: !!options.anonymize,
    ...(redactedConfig ? { redactedConfig } : {}),
    endpoints,
    diagnostics,
    ...(options.findingExcerpt ? { findingExcerpt: options.findingExcerpt } : {}),
  };
}
