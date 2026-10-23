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
  headers: z.record(z.string()),
  body: z.string().optional(),
  effect: EffectSchema,
});
export type RequestPlan = z.infer<typeof RequestPlanSchema>;

export const ResponseResultSchema = z.object({
  status: z.number().int(),
  statusText: z.string(),
  headers: z.record(z.string()),
  body: z.string(),
  truncated: z.boolean(),
  byteLength: z.number().int().nonnegative(),
});
export type ResponseResult = z.infer<typeof ResponseResultSchema>;

export const ExecutionErrorSchema = z.object({
  kind: z.enum(['timeout', 'network', 'abort', 'other']),
  message: z.string(),
});
export type ExecutionError = z.infer<typeof ExecutionErrorSchema>;

export const ExecutionResultSchema = z.object({
  endpointId: z.string(),
  request: RequestPlanSchema,
  response: ResponseResultSchema.optional(),
  error: ExecutionErrorSchema.optional(),
  durationMs: z.number().nonnegative(),
});
export type ExecutionResult = z.infer<typeof ExecutionResultSchema>;

export const RunnerLimitsSchema = z.object({
  timeoutMs: z.number().int().positive().default(5000),
  maxResponseBytes: z.number().int().positive().default(1024 * 1024),
  maxRequests: z.number().int().positive().default(50),
  concurrency: z.number().int().positive().default(5),
  retries: z.number().int().nonnegative().default(0),
});
export type RunnerLimits = z.infer<typeof RunnerLimitsSchema>;

export const RunnerAuthSchema = z.object({
  header: z.string().default('Authorization'),
  value: z.string().optional(),
  envVar: z.string().optional(),
});
export type RunnerAuth = z.infer<typeof RunnerAuthSchema>;

export const AllowedEffectSchema = z.enum(['read', 'write', 'destructive']);
export type AllowedEffect = z.infer<typeof AllowedEffectSchema>;

export const SuppressionSchema = z.object({
  rule: z.string().optional(),
  endpoint: z.string().optional(),
  fingerprint: z.string().optional(),
  reason: z
    .string({ required_error: 'Suppression reason is required' })
    .min(1, 'Suppression reason is required'),
  expires: z.string().optional(),
});
export type Suppression = z.infer<typeof SuppressionSchema>;

export const PublicEndpointSchema = z.object({
  endpoint: z.string().min(1, 'Endpoint identifier is required'),
  reason: z.string().min(1, 'Public endpoint reason is required'),
});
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

export const RunnerConfigSchema = z.object({
  baseUrl: z.string().url('baseUrl must be a valid URL'),
  auth: RunnerAuthSchema.optional(),
  skip: z.array(z.string()).default([]),
  allowedEffects: z.array(AllowedEffectSchema).default(['read']),
  pathParamSamples: z.record(z.union([z.string(), z.number()])).default({}),
  limits: RunnerLimitsSchema.default({}),
  allowRemote: z.boolean().default(false),
  followRedirects: z.boolean().default(false),
  probePaths: z.array(z.string()).optional(),
  suppressions: z.array(SuppressionSchema).optional(),
  public: z.array(z.union([z.string(), PublicEndpointSchema])).optional(),
});
export type RunnerConfig = z.infer<typeof RunnerConfigSchema>;
export type RunnerConfigInput = z.input<typeof RunnerConfigSchema>;

export const SessionMetaSchema = z.object({
  sessionId: z.string(),
  createdAt: z.string(),
  durationMs: z.number().nonnegative(),
  targetBaseUrl: z.string(),
  toolVersion: z.string().default('0.1.0'),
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
