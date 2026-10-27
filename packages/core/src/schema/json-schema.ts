import { zodToJsonSchema } from 'zod-to-json-schema';
import { ApiModelSchema } from './model.js';
import { ReportSchema } from './test-engine.js';
import { RunnerConfigSchema } from './runner.js';

/**
 * Returns the OpenAPI/JSON Schema (draft-07) representation of ApiModel.
 */
export function getApiModelJsonSchema(): Record<string, unknown> {
  return zodToJsonSchema(ApiModelSchema, {
    name: 'ApiModel',
    $refStrategy: 'none',
  }) as Record<string, unknown>;
}

/**
 * Returns the OpenAPI/JSON Schema (draft-07) representation of Report.
 */
export function getReportJsonSchema(): Record<string, unknown> {
  return zodToJsonSchema(ReportSchema, {
    name: 'Report',
    $refStrategy: 'none',
  }) as Record<string, unknown>;
}

/**
 * Returns the JSON Schema (draft-07) representation of RunnerConfig.
 * Used to generate packages/runner/config.schema.json and to power
 * drift detection: if the Zod schema changes, the committed file must
 * be regenerated via `pnpm --filter @mantis/runner gen:schema`.
 */
export function getRunnerConfigJsonSchema(): Record<string, unknown> {
  return zodToJsonSchema(RunnerConfigSchema, {
    name: 'RunnerConfig',
    $refStrategy: 'none',
  }) as Record<string, unknown>;
}
