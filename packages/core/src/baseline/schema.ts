import { z } from 'zod';
import { DiagnosticCodeSchema } from '../schema/diagnostics.js';
import { assertBoundedInput } from '../input-bounds.js';

export const BaselineFindingEntrySchema = z.object({
  fingerprint: z.string().min(1, 'Fingerprint must not be empty'),
  ruleId: z.string().min(1, 'ruleId must not be empty'),
  endpointId: z.string().min(1, 'endpointId must not be empty'),
  message: z.string(),
  evidenceHash: z.string().optional(),
  file: z.string().optional(),
});
export type BaselineFindingEntry = z.infer<typeof BaselineFindingEntrySchema>;

export const BaselineDiagnosticEntrySchema = z.object({
  fingerprint: z.string().min(1, 'Fingerprint must not be empty'),
  code: DiagnosticCodeSchema,
  message: z.string(),
  file: z.string().optional(),
});
export type BaselineDiagnosticEntry = z.infer<typeof BaselineDiagnosticEntrySchema>;

export const BaselineSchema = z.object({
  version: z.literal(1).default(1),
  findings: z.array(BaselineFindingEntrySchema).default([]),
  diagnostics: z.array(BaselineDiagnosticEntrySchema).default([]),
});
export type Baseline = z.infer<typeof BaselineSchema>;

/**
 * Recursively sorts all object keys alphabetically for deterministic JSON output.
 */
function sortObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeys);
  }
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    const sortedObj: Record<string, unknown> = {};
    const keys = Object.keys(value as Record<string, unknown>).sort();
    for (const key of keys) {
      sortedObj[key] = sortObjectKeys((value as Record<string, unknown>)[key]);
    }
    return sortedObj;
  }
  return value;
}

/**
 * Serializes a Baseline into a deterministic, byte-identical JSON string.
 * All entries are sorted by fingerprint, and all object keys are sorted alphabetically.
 */
export function serializeDeterministicBaseline(baseline: Baseline): string {
  // Sort findings by fingerprint (and secondary ruleId, endpointId)
  const sortedFindings = [...baseline.findings].sort((a, b) => {
    const cmp = a.fingerprint.localeCompare(b.fingerprint);
    if (cmp !== 0) return cmp;
    const ruleCmp = a.ruleId.localeCompare(b.ruleId);
    if (ruleCmp !== 0) return ruleCmp;
    return a.endpointId.localeCompare(b.endpointId);
  });

  // Sort diagnostics by fingerprint
  const sortedDiagnostics = [...baseline.diagnostics].sort((a, b) => {
    const cmp = a.fingerprint.localeCompare(b.fingerprint);
    if (cmp !== 0) return cmp;
    return a.code.localeCompare(b.code);
  });

  const rawObj = {
    version: baseline.version ?? 1,
    findings: sortedFindings,
    diagnostics: sortedDiagnostics,
  };

  const keySortedObj = sortObjectKeys(rawObj);
  return JSON.stringify(keySortedObj, null, 2) + '\n';
}

/**
 * Parses and validates a baseline JSON string against BaselineSchema.
 */
export function parseBaseline(jsonString: string): Baseline {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch (err) {
    throw new Error(`Failed to parse baseline JSON: ${(err as Error).message}`);
  }
  assertBoundedInput(parsed);
  const result = BaselineSchema.safeParse(parsed);
  if (!result.success) {
    const formattedErrors = result.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid baseline file:\n${formattedErrors}`);
  }
  return result.data;
}
