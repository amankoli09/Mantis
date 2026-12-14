import { z } from 'zod';
import { ApiModelSchema } from './model.js';
import { ReportSchema } from './test-engine.js';
import { RunnerConfigSchema } from './runner.js';

/**
 * Returns the OpenAPI/JSON Schema (draft-07) representation of ApiModel.
 */
export function getApiModelJsonSchema(): Record<string, unknown> {
  return namedSchema('ApiModel', ApiModelSchema);
}

/**
 * Returns the OpenAPI/JSON Schema (draft-07) representation of Report.
 */
export function getReportJsonSchema(): Record<string, unknown> {
  return namedSchema('Report', ReportSchema);
}

/**
 * Returns the JSON Schema (draft-07) representation of RunnerConfig.
 * Used to generate packages/runner/config.schema.json and to power
 * drift detection: if the Zod schema changes, the committed file must
 * be regenerated via `pnpm --filter @mantis/runner gen:schema`.
 */
export function getRunnerConfigJsonSchema(): Record<string, unknown> {
  return namedSchema('RunnerConfig', RunnerConfigSchema);
}

function namedSchema(name: string, schema: z.ZodType): Record<string, unknown> {
  const generated = z.toJSONSchema(schema, {
    target: 'draft-07',
    reused: 'inline',
    unrepresentable: 'any',
  }) as Record<string, unknown>;

  return {
    $ref: `#/definitions/${name}`,
    definitions: { [name]: generated },
  };
}
