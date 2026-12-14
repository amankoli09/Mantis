import { z } from 'zod';
import { assertBoundedInput } from '../input-bounds.js';
import { HttpMethodSchema } from './endpoint.js';
import { ProvenanceSchema } from './provenance.js';
import {
  RequestPlanSchema,
  ResponseResultSchema,
  SkipReasonSchema,
  CompatibleExecutionErrorSchema,
} from './runner.js';

export const ExpectedBehaviorSchema = z.enum(['should-accept', 'should-reject']);
export type ExpectedBehavior = z.infer<typeof ExpectedBehaviorSchema>;

export const TestCaseSchema = z.object({
  id: z.string(),
  endpointId: z.string(),
  generatorId: z.string(),
  description: z.string(),
  expectedBehavior: ExpectedBehaviorSchema,
  request: RequestPlanSchema,
  baselineConfidence: z.enum(['high', 'low']).optional(),
  field: z.string().optional(),
  skip: SkipReasonSchema.optional(),
});
export type TestCase = z.infer<typeof TestCaseSchema>;

export const TestResultStatusSchema = z.enum(['passed', 'failed', 'skipped', 'not-run']);
export type TestResultStatus = z.infer<typeof TestResultStatusSchema>;

export const TestResultSchema = z.object({
  testId: z.string(),
  endpointId: z.string(),
  generatorId: z.string(),
  status: TestResultStatusSchema,
  skipReason: SkipReasonSchema.optional(),
  request: RequestPlanSchema,
  response: ResponseResultSchema.optional(),
  error: CompatibleExecutionErrorSchema.optional(),
});
export type TestResult = z.infer<typeof TestResultSchema>;

export const FindingRequestExcerptSchema = z.object({
  method: HttpMethodSchema,
  path: z.string(),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.string().optional(),
});
export type FindingRequestExcerpt = z.infer<typeof FindingRequestExcerptSchema>;

export const FindingResponseExcerptSchema = z.object({
  status: z.number().int().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  bodySnippet: z.string().optional(),
});
export type FindingResponseExcerpt = z.infer<typeof FindingResponseExcerptSchema>;

export const FindingEvidenceSchema = z.object({
  request: FindingRequestExcerptSchema,
  response: FindingResponseExcerptSchema,
});
export type FindingEvidence = z.infer<typeof FindingEvidenceSchema>;

export const FindingSourceSchema = z.object({
  file: z.string(),
  line: z.number().int().positive(),
  fieldProvenance: ProvenanceSchema.extend({
    name: z.string().optional(),
  }).optional(),
});
export type FindingSource = z.infer<typeof FindingSourceSchema>;

export const FindingSeveritySchema = z.enum(['error', 'warning', 'info']);
export type FindingSeverity = z.infer<typeof FindingSeveritySchema>;

export const FindingConfidenceSchema = z.enum(['high', 'medium', 'low']);
export type FindingConfidence = z.infer<typeof FindingConfidenceSchema>;

export const FindingSchema = z.object({
  ruleId: z.string(),
  severity: FindingSeveritySchema,
  endpointId: z.string(),
  message: z.string(),
  evidence: FindingEvidenceSchema,
  source: FindingSourceSchema,
  confidence: FindingConfidenceSchema,
  confidenceReason: z.string().optional(),
});
export type Finding = z.infer<typeof FindingSchema>;

export const CONFIDENCE_LEVEL_RANK: Record<FindingConfidence, number> = {
  low: 1,
  medium: 2,
  high: 3,
};

export function filterFindingsByConfidence(
  findings: Finding[],
  minConfidence: FindingConfidence = 'medium',
): Finding[] {
  const minRank = CONFIDENCE_LEVEL_RANK[minConfidence] ?? 2;
  return findings.filter((f) => (CONFIDENCE_LEVEL_RANK[f.confidence] ?? 1) >= minRank);
}


export const ReportSummarySchema = z.object({
  total: z.number().int().nonnegative(),
  passed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  notRun: z.number().int().nonnegative().default(0).optional(),
});
export type ReportSummary = z.infer<typeof ReportSummarySchema>;

export const CircuitBreakerMetaSchema = z.object({
  tripped: z.boolean(),
  consecutiveFailures: z.number().int(),
  lastResponsiveRequest: RequestPlanSchema.optional(),
  firstFailingRequest: RequestPlanSchema.optional(),
});
export type CircuitBreakerMeta = z.infer<typeof CircuitBreakerMetaSchema>;

export const ReportMetaSchema = z.object({
  generatedAt: z.string().optional(),
  durationMs: z.number().nonnegative().optional(),
  circuitBreaker: CircuitBreakerMetaSchema.optional(),
});
export type ReportMeta = z.infer<typeof ReportMetaSchema>;

export const ReportSchema = z.object({
  reportVersion: z.enum(['1.0.0', '1.1.0']).default('1.1.0'),
  summary: ReportSummarySchema,
  findings: z.array(FindingSchema),
  results: z.array(TestResultSchema),
  meta: ReportMetaSchema.optional(),
});
export type Report = z.infer<typeof ReportSchema>;

export function validateReport(data: unknown): {
  success: boolean;
  data?: Report;
  errors?: z.ZodIssue[];
} {
  assertBoundedInput(data);
  const result = ReportSchema.safeParse(data);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return { success: false, errors: result.error.issues };
}
