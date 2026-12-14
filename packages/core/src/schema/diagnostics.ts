import { z } from 'zod';
import { ProvenanceSchema } from './provenance.js';

export const DiagnosticCodeSchema = z.enum([
  'MT-P001',
  'MT-R001',
  'MT-R002',
  'MT-R003',
  'MT-R004',
  'MT-R005',
  'MT-I001',
  'MT-I002',
  'MT-T001',
  'MT-T002',
]);
export type DiagnosticCode = z.infer<typeof DiagnosticCodeSchema>;

export const DiagnosticSeveritySchema = z.enum(['error', 'warning', 'info']);
export type DiagnosticSeverity = z.infer<typeof DiagnosticSeveritySchema>;

export const DiagnosticSchema = z.object({
  code: DiagnosticCodeSchema,
  severity: DiagnosticSeveritySchema,
  message: z.string().min(1, 'Diagnostic message must not be empty'),
  file: z.string().optional(),
  line: z.number().int().nonnegative('Line number must be non-negative').optional(),
  column: z.number().int().nonnegative('Column number must be non-negative').optional(),
  provenance: ProvenanceSchema.optional(),
  details: z.record(z.string(), z.unknown()).optional(),
});

export type Diagnostic = z.infer<typeof DiagnosticSchema>;

export interface DiagnosticDefinition<P = Record<string, unknown>> {
  code: DiagnosticCode;
  defaultSeverity: DiagnosticSeverity;
  title: string;
  description: string;
  template: (params: P) => string;
}

export type DiagnosticParamsMap = {
  'MT-P001': { file: string; reason: string };
  'MT-R001': { importPath: string; sourceFile: string };
  'MT-R002': { mountPath: string; routerIdentifier?: string };
  'MT-R003': { rawExpression: string };
  'MT-R004': { routerIdentifier: string };
  'MT-R005': { feature: string };
  'MT-I001': { handlerName?: string; reason?: string };
  'MT-I002': { middlewareName?: string; reason?: string };
  'MT-T001': { fieldName: string; reason: string };
  'MT-T002': { typeName?: string; reason: string };
};

export const DIAGNOSTICS_REGISTRY = {
  'MT-P001': {
    code: 'MT-P001',
    defaultSeverity: 'error',
    title: 'Parse Error',
    description: 'Syntax or parse error encountered by Babel parser; file is safely skipped.',
    template: (params: { file: string; reason: string }) =>
      `Failed to parse file "${params.file}": ${params.reason}`,
  },
  'MT-R001': {
    code: 'MT-R001',
    defaultSeverity: 'warning',
    title: 'Unresolved Import',
    description: 'Imported router or controller file path cannot be resolved on disk.',
    template: (params: { importPath: string; sourceFile: string }) =>
      `Could not resolve import "${params.importPath}" from "${params.sourceFile}"`,
  },
  'MT-R002': {
    code: 'MT-R002',
    defaultSeverity: 'warning',
    title: 'Unresolved Router Mount',
    description: 'Router mount target cannot be resolved or forms a cyclic mount dependency.',
    template: (params: { mountPath: string; routerIdentifier?: string }) =>
      `Could not resolve router mounted at "${params.mountPath}"${params.routerIdentifier ? ` for identifier "${params.routerIdentifier}"` : ''}`,
  },
  'MT-R003': {
    code: 'MT-R003',
    defaultSeverity: 'info',
    title: 'Dynamic Path',
    description: 'Route path uses dynamic runtime expression (template, function, or variable).',
    template: (params: { rawExpression: string }) =>
      `Route path uses dynamic runtime expression: ${params.rawExpression}`,
  },
  'MT-R004': {
    code: 'MT-R004',
    defaultSeverity: 'warning',
    title: 'Unmounted Router',
    description: 'Router is declared with routes but is never mounted to the application graph.',
    template: (params: { routerIdentifier: string }) =>
      `Router "${params.routerIdentifier}" is declared but never mounted to the application`,
  },
  'MT-R005': {
    code: 'MT-R005',
    defaultSeverity: 'warning',
    title: 'Unsupported Fastify Route Declaration',
    description: 'A Fastify route declaration cannot be fully represented or resolved statically.',
    template: (params: { feature: string }) =>
      `Fastify route declaration uses unsupported feature: ${params.feature}`,
  },
  'MT-I001': {
    code: 'MT-I001',
    defaultSeverity: 'info',
    title: 'Unresolved Handler',
    description: 'Route handler expression could not be statically resolved.',
    template: (params: { handlerName?: string; reason?: string }) =>
      `Route handler could not be statically resolved${params.handlerName ? `: ${params.handlerName}` : ''}${params.reason ? ` (${params.reason})` : ''}`,
  },
  'MT-I002': {
    code: 'MT-I002',
    defaultSeverity: 'info',
    title: 'Unresolved Middleware',
    description: 'Middleware expression could not be statically resolved.',
    template: (params: { middlewareName?: string; reason?: string }) =>
      `Middleware could not be statically resolved${params.middlewareName ? `: ${params.middlewareName}` : ''}${params.reason ? ` (${params.reason})` : ''}`,
  },
  'MT-T001': {
    code: 'MT-T001',
    defaultSeverity: 'warning',
    title: 'Type Disagreement',
    description: 'Inferred parameter access in handler code disagrees with declared TypeScript type definition.',
    template: (params: { fieldName: string; reason: string }) =>
      `Disagreement between inferred access and declared type for field "${params.fieldName}": ${params.reason}`,
  },
  'MT-T002': {
    code: 'MT-T002',
    defaultSeverity: 'info',
    title: 'Unsupported TypeScript Type',
    description: 'Complex TypeScript type construct cannot be statically resolved without type checking.',
    template: (params: { typeName?: string; reason: string }) =>
      `Complex TypeScript type${params.typeName ? ` "${params.typeName}"` : ''} marked as unknown: ${params.reason}`,
  },
} as const satisfies { [K in DiagnosticCode]: DiagnosticDefinition<DiagnosticParamsMap[K]> };

export function createDiagnostic<C extends DiagnosticCode>(
  code: C,
  params: DiagnosticParamsMap[C],
  options?: {
    severity?: DiagnosticSeverity;
    file?: string;
    line?: number;
    column?: number;
    provenance?: z.infer<typeof ProvenanceSchema>;
    details?: Record<string, unknown>;
  },
): Diagnostic {
  const definition = DIAGNOSTICS_REGISTRY[code];
  const message = definition.template(params as never);

  const paramsObj = params as Record<string, unknown>;
  const inferredFile =
    typeof paramsObj.file === 'string'
      ? paramsObj.file
      : typeof paramsObj.sourceFile === 'string'
        ? paramsObj.sourceFile
        : undefined;

  const file = options?.file ?? options?.provenance?.filePath ?? inferredFile;
  const line = options?.line ?? options?.provenance?.line;
  const column = options?.column ?? options?.provenance?.column;

  return {
    code,
    severity: options?.severity ?? definition.defaultSeverity,
    message,
    ...(file !== undefined ? { file } : {}),
    ...(line !== undefined ? { line } : {}),
    ...(column !== undefined ? { column } : {}),
    ...(options?.provenance ? { provenance: options.provenance } : {}),
    ...(options?.details ? { details: options.details } : {}),
  };
}
