/**
 * Generates packages/runner/config.schema.json from the Zod RunnerConfigSchema.
 *
 * Generator: zodToJsonSchema (zod-to-json-schema@^3.24.1) via @mantis/core's
 * getRunnerConfigJsonSchema() — the same mechanism that produces
 * packages/core/api-model.schema.json and packages/core/report.schema.json.
 *
 * Run with:
 *   pnpm --filter @mantis/runner gen:schema
 *
 * Commit the result. The drift test in packages/runner/tests/config.test.ts
 * fails if the committed file diverges from a fresh generation.
 */
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getRunnerConfigJsonSchema } from '@mantis/core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const outputPath = resolve(__dirname, '../config.schema.json');
const schema = getRunnerConfigJsonSchema();
writeFileSync(outputPath, JSON.stringify(schema, null, 2) + '\n', 'utf-8');
console.log(`Generated JSON Schema at: ${outputPath}`);
