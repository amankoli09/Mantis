import { z } from 'zod';
import { FindingSeveritySchema, FindingConfidenceSchema } from './test-engine.js';

export const FindingRuleCategorySchema = z.enum([
  'Robustness',
  'Reliability',
  'Security',
  'Consistency',
  'Runtime Oracle',
]);
export type FindingRuleCategory = z.infer<typeof FindingRuleCategorySchema>;

export const FindingRuleDefinitionSchema = z.object({
  ruleId: z.string(),
  category: FindingRuleCategorySchema,
  defaultSeverity: FindingSeveritySchema,
  defaultConfidence: FindingConfidenceSchema,
  description: z.string(),
});
export type FindingRuleDefinition = z.infer<typeof FindingRuleDefinitionSchema>;

/**
 * Source of truth registry for findings emitted during cross-analysis
 * between the static model and runtime test results.
 */
export const CROSS_ANALYSIS_RULES: Record<string, FindingRuleDefinition> = {
  'route-in-code-404-live': {
    ruleId: 'route-in-code-404-live',
    category: 'Consistency',
    defaultSeverity: 'warning',
    defaultConfidence: 'high',
    description: 'Route statically confirmed in source code returned HTTP 404 at runtime.',
  },
  'live-route-not-in-code': {
    ruleId: 'live-route-not-in-code',
    category: 'Security',
    defaultSeverity: 'warning',
    defaultConfidence: 'high',
    description:
      'Runtime probe path returned a live response but the route is missing from source code.',
  },
  'consistency/status-code-deviation': {
    ruleId: 'consistency/status-code-deviation',
    category: 'Consistency',
    defaultSeverity: 'info',
    defaultConfidence: 'medium',
    description:
      'Error status code deviates from the dominant status convention across sibling routes.',
  },
  'consistency/error-response-shape': {
    ruleId: 'consistency/error-response-shape',
    category: 'Consistency',
    defaultSeverity: 'info',
    defaultConfidence: 'medium',
    description:
      'Error response JSON keys deviate from the dominant error response shape across the API.',
  },
} as const;
