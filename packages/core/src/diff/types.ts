import { z } from 'zod';
import {
  HttpMethodSchema,
  EffectSchema,
  AuthTypeSchema,
} from '../schema/endpoint.js';
import type { Diagnostic } from '../schema/diagnostics.js';

export const DiffRiskCategorySchema = z.enum(['breaking', 'security', 'reliability']);
export type DiffRiskCategory = z.infer<typeof DiffRiskCategorySchema>;

export const DiffRiskSeveritySchema = z.enum(['error', 'warning', 'info']);
export type DiffRiskSeverity = z.infer<typeof DiffRiskSeveritySchema>;

export const DiffRiskCodeSchema = z.enum([
  'MT-D001', // Breaking: Endpoint removed
  'MT-D002', // Breaking: Parameter added as required or became required
  'MT-D003', // Security: Authentication relaxed or removed
  'MT-D004', // Security: Effect escalated (e.g. read -> write/destructive)
  'MT-D005', // Reliability: Confidence degraded (e.g. confirmed -> uncertain)
]);
export type DiffRiskCode = z.infer<typeof DiffRiskCodeSchema>;

export const DiffRiskFlagSchema = z.object({
  code: DiffRiskCodeSchema,
  category: DiffRiskCategorySchema,
  severity: DiffRiskSeveritySchema,
  endpointId: z.string(),
  method: HttpMethodSchema,
  path: z.string(),
  message: z.string(),
  source: z
    .object({
      file: z.string(),
      line: z.number().int().nonnegative(),
    })
    .optional(),
  details: z.record(z.string(), z.unknown()).optional(),
});
export type DiffRiskFlag = z.infer<typeof DiffRiskFlagSchema>;

export const EndpointParameterDiffSchema = z.object({
  name: z.string(),
  in: z.enum(['path', 'query', 'header', 'cookie', 'body']),
  kind: z.enum(['added', 'removed', 'modified']),
  requiredChange: z
    .object({
      from: z.union([z.boolean(), z.literal('unknown')]),
      to: z.union([z.boolean(), z.literal('unknown')]),
    })
    .optional(),
  typeChange: z
    .object({
      from: z.string().optional(),
      to: z.string().optional(),
    })
    .optional(),
});
export type EndpointParameterDiff = z.infer<typeof EndpointParameterDiffSchema>;

export const EndpointDiffEntrySchema = z.object({
  id: z.string(),
  method: HttpMethodSchema,
  path: z.string(),
  status: z.enum(['added', 'removed', 'modified']),
  changes: z
    .object({
      auth: z
        .object({
          from: AuthTypeSchema,
          to: AuthTypeSchema,
        })
        .optional(),
      effect: z
        .object({
          from: EffectSchema,
          to: EffectSchema,
        })
        .optional(),
      confidence: z
        .object({
          from: z.enum(['confirmed', 'uncertain']),
          to: z.enum(['confirmed', 'uncertain']),
        })
        .optional(),
      parameters: z.array(EndpointParameterDiffSchema).optional(),
    })
    .optional(),
  riskFlags: z.array(DiffRiskFlagSchema).default([]),
});
export type EndpointDiffEntry = z.infer<typeof EndpointDiffEntrySchema>;

export const ApiModelDiffSchema = z.object({
  kind: z.literal('api-model'),
  summary: z.object({
    totalBase: z.number(),
    totalHead: z.number(),
    added: z.number(),
    removed: z.number(),
    modified: z.number(),
    breaking: z.number(),
    security: z.number(),
    reliability: z.number(),
  }),
  addedEndpoints: z.array(EndpointDiffEntrySchema),
  removedEndpoints: z.array(EndpointDiffEntrySchema),
  modifiedEndpoints: z.array(EndpointDiffEntrySchema),
  riskFlags: z.array(DiffRiskFlagSchema),
  addedDiagnostics: z.array(z.custom<Diagnostic>()),
  resolvedDiagnostics: z.array(z.custom<Diagnostic>()),
});
export type ApiModelDiff = z.infer<typeof ApiModelDiffSchema>;

export const DIFF_RISK_REGISTRY: Record<
  DiffRiskCode,
  {
    code: DiffRiskCode;
    title: string;
    category: DiffRiskCategory;
    severity: DiffRiskSeverity;
    description: string;
  }
> = {
  'MT-D001': {
    code: 'MT-D001',
    title: 'Endpoint Removed',
    category: 'breaking',
    severity: 'error',
    description: 'An existing endpoint was removed, breaking clients calling this route.',
  },
  'MT-D002': {
    code: 'MT-D002',
    title: 'Required Parameter Added or Changed',
    category: 'breaking',
    severity: 'error',
    description:
      'A parameter became required or a new required parameter was added to an existing endpoint.',
  },
  'MT-D003': {
    code: 'MT-D003',
    title: 'Authentication Relaxed',
    category: 'security',
    severity: 'error',
    description:
      'Authentication requirements were removed, weakened, or middleware was bypassed.',
  },
  'MT-D004': {
    code: 'MT-D004',
    title: 'Effect Escalated',
    category: 'security',
    severity: 'warning',
    description:
      'Endpoint side-effect escalated to a higher risk level (e.g. read -> write or write -> destructive).',
  },
  'MT-D005': {
    code: 'MT-D005',
    title: 'Confidence Degraded',
    category: 'reliability',
    severity: 'warning',
    description:
      'Endpoint confidence degraded from confirmed to uncertain due to dynamic or unresolved routing.',
  },
};
