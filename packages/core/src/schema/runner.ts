import { z } from 'zod';
import { EffectSchema, HttpMethodSchema } from './endpoint.js';

export const SkipReasonCodeSchema = z.enum([
  'disallowed-effect-unknown',
  'uncertain-endpoint',
  'explicitly-skipped',
  'effect-not-allowed',
  'no-sample-for-path-param',
]);
export type SkipReasonCode = z.infer<typeof SkipReasonCodeSchema>;

export const SkipReasonSchema = z.object({
  code: SkipReasonCodeSchema,
  message: z.string(),
  endpointId: z.string(),
  paramName: z.string().optional(),
});
export type SkipReason = z.infer<typeof SkipReasonSchema>;

export const RequestPlanSchema = z.object({
  endpointId: z.string(),
  method: HttpMethodSchema,
  url: z.string().url(),
  headers: z.record(z.string(), z.string()),
  body: z.string().optional(),
  bodyEncoding: z.literal('base64').optional(),
  effect: EffectSchema,
});
export type RequestPlan = z.infer<typeof RequestPlanSchema>;

export const ResponseResultSchema = z.object({
  status: z.number().int(),
  statusText: z.string(),
  headers: z.record(z.string(), z.string()),
  body: z.string(),
  truncated: z.boolean(),
  byteLength: z.number().int().nonnegative(),
});
export type ResponseResult = z.infer<typeof ResponseResultSchema>;

export const ExecutionErrorKindSchema = z.enum([
  'connection-refused',
  'connection-reset',
  'timeout',
  'dns',
  'tls',
  'aborted',
  'other',
]);
export type ExecutionErrorKind = z.infer<typeof ExecutionErrorKindSchema>;

export const ExecutionErrorSchema = z.object({
  kind: ExecutionErrorKindSchema,
  message: z.string(),
});
export type ExecutionError = z.infer<typeof ExecutionErrorSchema>;

export const CompatibleExecutionErrorSchema = z.union([
  ExecutionErrorSchema,
  z.string().transform((msg) => ({ kind: 'other' as const, message: msg })),
]);

export const ExecutionResultSchema = z.object({
  endpointId: z.string(),
  request: RequestPlanSchema,
  response: ResponseResultSchema.optional(),
  error: CompatibleExecutionErrorSchema.optional(),
  durationMs: z.number().nonnegative(),
});
export type ExecutionResult = z.infer<typeof ExecutionResultSchema>;

export const RunnerLimitsSchema = z.object({
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe('Maximum request duration in milliseconds before aborting.'),
  maxResponseBytes: z
    .number()
    .int()
    .positive()
    .default(1024 * 1024)
    .describe('Maximum response body bytes before truncating stream.'),
  maxRequests: z
    .number()
    .int()
    .positive()
    .default(50)
    .describe('Maximum number of HTTP requests allowed per session.'),
  concurrency: z
    .number()
    .int()
    .positive()
    .default(5)
    .describe('Maximum concurrent in-flight HTTP requests.'),
  retries: z
    .number()
    .int()
    .nonnegative()
    .default(0)
    .describe('Number of automated retries on network errors.'),
  maxConsecutiveFailures: z
    .number()
    .int()
    .positive()
    .default(3)
    .optional()
    .describe('Trip circuit breaker after N consecutive network/connection failures.'),
}).strict();
export type RunnerLimits = z.infer<typeof RunnerLimitsSchema>;

export const RunnerAuthSchema = z.object({
  header: z
    .string()
    .default('Authorization')
    .describe('Header name to attach credentials to.'),
  value: z
    .string()
    .optional()
    .describe('Static token value (prefer envVar to avoid committing secrets).'),
  envVar: z
    .string()
    .optional()
    .describe('Environment variable name holding secret token (read at runtime, redacted from reports).'),
}).strict();
export type RunnerAuth = z.infer<typeof RunnerAuthSchema>;

export const AllowedEffectSchema = z.enum(['read', 'write', 'destructive']);
export type AllowedEffect = z.infer<typeof AllowedEffectSchema>;

export const SuppressionSchema = z.object({
  rule: z.string().optional(),
  endpoint: z.string().optional(),
  fingerprint: z.string().optional(),
  reason: z
    .string('Suppression reason is required')
    .min(1, 'Suppression reason is required'),
  expires: z.string().optional(),
}).strict();
export type Suppression = z.infer<typeof SuppressionSchema>;

export const PublicEndpointSchema = z.object({
  endpoint: z.string().min(1, 'Endpoint identifier is required'),
  reason: z.string().min(1, 'Public endpoint reason is required'),
}).strict();
export type PublicEndpoint = z.infer<typeof PublicEndpointSchema>;

/**
 * Checks a list of suppressions for any that have expired past the given date.
 */
export function checkExpiredSuppressions(
  suppressions: Suppression[],
  now: Date = new Date(),
): { expired: Suppression[]; valid: Suppression[] } {
  const expired: Suppression[] = [];
  const valid: Suppression[] = [];

  for (const s of suppressions) {
    if (s.expires) {
      const expDate = new Date(s.expires);
      if (isNaN(expDate.getTime())) {
        throw new Error(`Invalid expiration date format for suppression: "${s.expires}"`);
      }
      if (expDate.getTime() < now.getTime()) {
        expired.push(s);
        continue;
      }
    }
    valid.push(s);
  }

  return { expired, valid };
}

export const ServerConfigSchema = z
  .object({
    autoStart: z
      .boolean()
      .default(true)
      .describe('Automatically start the target server when nothing is listening at baseUrl (loopback targets only).'),
    command: z
      .string()
      .min(1)
      .optional()
      .describe('Custom command used to start the target server (e.g. "npm run start"). Overrides automatic detection.'),
    cwd: z
      .string()
      .min(1)
      .optional()
      .describe('Working directory for the start command, resolved relative to the scanned project root.'),
    env: z
      .record(z.string(), z.string())
      .optional()
      .describe('Extra environment variables passed to the auto-started server. PORT is set from baseUrl unless overridden here.'),
    readyPath: z
      .string()
      .min(1)
      .optional()
      .describe('Optional HTTP path (e.g. "/health") polled until it returns a non-5xx response before tests run.'),
    timeoutMs: z
      .number()
      .int()
      .positive()
      .default(15000)
      .describe('Maximum time in milliseconds to wait for the auto-started server to become ready.'),
  })
  .strict();
export type ServerConfig = z.infer<typeof ServerConfigSchema>;

export const RunnerConfigSchema = z.object({
  $schema: z
    .string()
    .optional()
    .describe('JSON Schema URI for configuration validation and editor autocompletion.'),
  baseUrl: z
    .string()
    .url('baseUrl must be a valid URL')
    .describe('Target running API base URL. Must be valid HTTP/HTTPS URL on local loopback unless allowRemote is true.'),
  auth: RunnerAuthSchema.optional().describe('Optional authentication credentials for authenticated test generation.'),
  server: ServerConfigSchema.optional().describe('Optional target server auto-start configuration. Starts the local API when nothing is listening at baseUrl.'),
  skip: z
    .array(z.string())
    .default([])
    .describe('List of endpoint IDs (e.g. DELETE /users/:id) or wildcard glob patterns (e.g. /admin/*) to skip during testing.'),
  allowedEffects: z
    .array(AllowedEffectSchema)
    .default(['read'])
    .describe('Permitted mutation effects. unknown is never permitted. destructive also requires --allow-destructive CLI flag.'),
  pathParamSamples: z
    .record(z.string(), z.union([z.string(), z.number()]))
    .default({})
    .describe('Concrete sample values for dynamic path parameters (e.g. {"id": "1", "slug": "demo"}). Missing samples safely skip the endpoint.'),
  parameterSamples: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional()
    .describe('Sample values for query, header and cookie parameters, keyed by parameter name.'),
  bodyOverrides: z
    .record(z.string(), z.record(z.string(), z.unknown()))
    .optional()
    .describe('Optional JSON body overrides keyed by endpoint ID (e.g. {"POST /users": {"name": "demo"}}). Overrides or extends values synthesized from extracted body schemas.'),
  binaryFiles: z.record(z.string(), z.record(z.string(), z.object({
    path: z.string().min(1),
    filename: z.string().min(1).optional(),
    contentType: z.string().regex(/^[\w.+-]+\/[\w.+-]+$/).optional(),
  }).strict())).optional().describe('Explicit local files for multipart fields or the octet-stream body, keyed by endpoint ID and field name.'),
  binarySamples: z.record(z.string(), z.record(z.string(), z.object({
    base64: z.string().max(1_398_104).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
    filename: z.string().min(1).optional(),
    contentType: z.string().regex(/^[\w.+-]+\/[\w.+-]+$/).optional(),
  }).strict())).optional().describe('Encoded binary samples, populated from binaryFiles when loading configuration.'),
  limits: RunnerLimitsSchema.prefault({}).describe('Safety resource limits for request timeouts, concurrency, max response size, and retries.'),
  allowRemote: z
    .boolean()
    .default(false)
    .describe('Permit testing remote, non-loopback base URLs (disables local-only Host Guard).'),
  followRedirects: z
    .boolean()
    .default(false)
    .describe('Follow HTTP redirects. When enabled, redirects are strictly constrained to the same host.'),
  probePaths: z
    .array(z.string())
    .optional()
    .describe('List of probe paths checked at runtime to discover live routes not present in static code (live-route-not-in-code).'),
  suppressions: z
    .array(SuppressionSchema)
    .optional()
    .describe('Optional finding suppressions, matched by rule, endpoint, or fingerprint, with a required reason and optional expiration.'),
  public: z
    .array(z.union([z.string(), PublicEndpointSchema]))
    .optional()
    .describe('Optional public endpoint declarations, provided as endpoint strings or objects with a reason.'),
}).strict();
export type RunnerConfig = z.infer<typeof RunnerConfigSchema>;
export type RunnerConfigInput = z.input<typeof RunnerConfigSchema>;

export const SessionMetaSchema = z.object({
  sessionId: z.string(),
  createdAt: z.string(),
  durationMs: z.number().nonnegative(),
  targetBaseUrl: z.string(),
  toolVersion: z.string().default('0.1.0'),
  sessionVersion: z.enum(['1.0.0', '1.1.0']).default('1.1.0').optional(),
});
export type SessionMeta = z.infer<typeof SessionMetaSchema>;

export const SessionSchema = z.object({
  meta: SessionMetaSchema,
  config: RunnerConfigSchema,
  requests: z.array(ExecutionResultSchema),
  skips: z.array(SkipReasonSchema),
});
export type Session = z.infer<typeof SessionSchema>;

export const DryRunResultSchema = z.object({
  plans: z.array(RequestPlanSchema),
  skips: z.array(SkipReasonSchema),
});
export type DryRunResult = z.infer<typeof DryRunResultSchema>;
