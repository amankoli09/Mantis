import { z } from 'zod';

export const BundleEnvironmentSchema = z.object({
  mantisVersion: z.string(),
  nodeVersion: z.string(),
  osPlatform: z.string(),
  osArch: z.string(),
  osRelease: z.string().optional(),
});
export type BundleEnvironment = z.infer<typeof BundleEnvironmentSchema>;

export const BundleProjectMetadataSchema = z.object({
  framework: z.string(),
  dependencies: z.record(z.string(), z.string()).default({}),
  hasConfig: z.boolean(),
  sanitizedProjectName: z.string().optional(),
});
export type BundleProjectMetadata = z.infer<typeof BundleProjectMetadataSchema>;

export const BundleEndpointSummarySchema = z.object({
  method: z.string(),
  path: z.string(),
  confidence: z.enum(['confirmed', 'uncertain']),
  confidenceReason: z.string().nullable().optional(),
  effect: z.enum(['read', 'write', 'destructive', 'unknown']),
  authType: z.enum(['none', 'bearer', 'apiKey', 'cookie', 'custom', 'unknown']),
  paramCount: z.object({
    path: z.number(),
    query: z.number(),
    body: z.number(),
  }),
});
export type BundleEndpointSummary = z.infer<typeof BundleEndpointSummarySchema>;

export const BundleDiagnosticSummarySchema = z.object({
  code: z.string(),
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string(),
  sanitizedLocation: z.string().optional(),
});
export type BundleDiagnosticSummary = z.infer<typeof BundleDiagnosticSummarySchema>;

export const BundleFindingExcerptSchema = z.object({
  findingId: z.string().optional(),
  ruleId: z.string(),
  severity: z.string(),
  message: z.string(),
  endpointId: z.string(),
  sanitizedRequest: z.object({
    method: z.string(),
    url: z.string(),
    headers: z.record(z.string(), z.string()),
    body: z.unknown().optional(),
  }).optional(),
  sanitizedResponse: z.object({
    status: z.number(),
    headers: z.record(z.string(), z.string()),
    body: z.unknown().optional(),
  }).optional(),
});
export type BundleFindingExcerpt = z.infer<typeof BundleFindingExcerptSchema>;

export const DebugBundleSchema = z.object({
  bundleVersion: z.literal('1.0.0'),
  generatedAt: z.string(),
  environment: BundleEnvironmentSchema,
  project: BundleProjectMetadataSchema,
  anonymized: z.boolean(),
  redactedConfig: z.record(z.string(), z.unknown()).optional(),
  endpoints: z.array(BundleEndpointSummarySchema),
  diagnostics: z.array(BundleDiagnosticSummarySchema),
  findingExcerpt: BundleFindingExcerptSchema.optional(),
});
export type DebugBundle = z.infer<typeof DebugBundleSchema>;

export interface DebugBundleOptions {
  anonymize?: boolean;
  findingExcerpt?: BundleFindingExcerpt;
  rawConfig?: Record<string, unknown>;
  projectRoot?: string;
  projectName?: string;
  projectDependencies?: Record<string, string>;
}
