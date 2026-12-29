#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import console from 'node:console';
import { fileURLToPath } from 'node:url';
import { createCli } from '../packages/cli/dist/index.js';
import {
  RunnerConfigSchema,
  RunnerAuthSchema,
  RunnerLimitsSchema,
  ServerConfigSchema,
  DIAGNOSTICS_REGISTRY,
  BUILTIN_ORACLES,
  CROSS_ANALYSIS_RULES,
} from '../packages/core/dist/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

/**
 * Deterministically generates the CLI Reference Markdown from createCli() in packages/cli/dist/index.js.
 */
export function generateCliReference() {
  const cli = createCli();
  const lines = [];

  lines.push('# CLI Reference (`mantis`)');
  lines.push('');
  lines.push(
    '> **Note**: This reference is automatically generated from `packages/cli/src/cli.ts`. Do not edit by hand.',
  );
  lines.push('');
  lines.push(cli.description());
  lines.push('');
  lines.push('## Global Options');
  lines.push('');
  lines.push('| Option | Description |');
  lines.push('| :--- | :--- |');

  const globalOptions = [...cli.options].sort((a, b) => a.flags.localeCompare(b.flags));
  for (const opt of globalOptions) {
    lines.push(`| \`${opt.flags}\` | ${opt.description} |`);
  }
  lines.push('');

  lines.push('## Exit Codes');
  lines.push('');
  lines.push('| Exit Code | Meaning | Details |');
  lines.push('| :---: | :--- | :--- |');
  lines.push(
    '| **`0`** | **Success / Clean** | All tests passed clean, static scan succeeded, or findings below configured threshold. |',
  );
  lines.push(
    '| **`1`** | **Findings / Failures** | Runtime tests identified contract violations meeting or exceeding `--fail-on` threshold. |',
  );
  lines.push(
    '| **`2`** | **Usage / Safety / Config / Network Error** | Missing CLI arguments, invalid configuration, Host Guard violation, target unreachable, circuit breaker trip, or unconfirmed destructive execution. |',
  );
  lines.push('| **`3`** | **Internal Error** | Unhandled internal runtime exception. |');
  lines.push('');

  lines.push('## Commands');
  lines.push('');

  const commands = [...cli.commands].sort((a, b) => a.name().localeCompare(b.name()));

  for (const cmd of commands) {
    const cmdName = cmd.name();
    const argsUsage = (cmd._args || [])
      .map((a) => (a.required ? `<${a.name()}>` : `[${a.name()}]`))
      .join(' ');
    const fullCmdSig = `mantis ${cmdName}${argsUsage ? ' ' + argsUsage : ''}`;

    lines.push(`### \`${fullCmdSig}\``);
    lines.push('');
    lines.push(cmd.description());
    lines.push('');

    if (cmd._args && cmd._args.length > 0) {
      lines.push('#### Arguments');
      lines.push('');
      lines.push('| Argument | Description | Required |');
      lines.push('| :--- | :--- | :---: |');
      for (const arg of cmd._args) {
        lines.push(`| \`${arg.name()}\` | ${arg.description} | ${arg.required ? 'Yes' : 'No'} |`);
      }
      lines.push('');
    }

    if (cmd.options && cmd.options.length > 0) {
      lines.push('#### Options');
      lines.push('');
      lines.push('| Option | Description | Default |');
      lines.push('| :--- | :--- | :--- |');
      const sortedOpts = [...cmd.options].sort((a, b) => a.flags.localeCompare(b.flags));
      for (const opt of sortedOpts) {
        const defaultVal =
          opt.defaultValue !== undefined ? `\`${JSON.stringify(opt.defaultValue)}\`` : '-';
        lines.push(`| \`${opt.flags}\` | ${opt.description} | ${defaultVal} |`);
      }
      lines.push('');
    }
  }

  return lines.join('\n') + '\n';
}

/**
 * Helper to inspect a Zod schema property to extract formatted type, default value, and description.
 */
export function inspectZodProperty(schema) {
  let s = schema;
  let isOptional = false;
  let defaultValue = undefined;
  let hasDefault = false;

  const kind = (value) => value?._def?.typeName ?? value?._def?.type;
  while (s && s._def) {
    const currentKind = kind(s);
    if (currentKind === 'ZodOptional' || currentKind === 'optional') {
      isOptional = true;
      s = s._def.innerType;
    } else if (currentKind === 'ZodDefault' || currentKind === 'default' || currentKind === 'prefault') {
      hasDefault = true;
      defaultValue = typeof s._def.defaultValue === 'function' ? s._def.defaultValue() : s._def.defaultValue;
      s = s._def.innerType;
    } else {
      break;
    }
  }

  const typeName = kind(s);
  let formattedType = 'unknown';

  if (typeName === 'ZodString' || typeName === 'string') {
    const isUrl = s._def.checks?.some((c) => c.kind === 'url' || c._zod?.def?.check === 'string_format' && c._zod?.def?.format === 'url');
    formattedType = isUrl ? '`string` (URL)' : '`string`';
  } else if (typeName === 'ZodNumber' || typeName === 'number') {
    formattedType = '`number`';
  } else if (typeName === 'ZodBoolean' || typeName === 'boolean') {
    formattedType = '`boolean`';
  } else if (typeName === 'ZodArray' || typeName === 'array') {
    const element = s._def.element ?? s._def.type;
    const inner = inspectZodProperty(element);
    if (kind(element) === 'ZodEnum' || kind(element) === 'enum') {
      formattedType = '`(' + inner.formattedType.replace(/`/g, '') + ')[]`';
    } else {
      formattedType =
        inner.formattedType.startsWith('`') && inner.formattedType.endsWith('`')
          ? inner.formattedType.replace(/`$/, '[]`')
          : inner.formattedType + '[]';
    }
  } else if (typeName === 'ZodRecord' || typeName === 'record') {
    const valType = inspectZodProperty(s._def.valueType);
    formattedType = '`Record<string, ' + valType.formattedType.replace(/`/g, '') + '>`';
  } else if (typeName === 'ZodEnum' || typeName === 'enum') {
    const values = s._def.values ?? Object.values(s._def.entries ?? {});
    formattedType = values.map((v) => '"' + v + '"').join(' | ');
  } else if (typeName === 'ZodObject' || typeName === 'object') {
    formattedType = '`object`';
  } else if (typeName === 'ZodUnion' || typeName === 'union') {
    formattedType = s._def.options
      .map((opt) => inspectZodProperty(opt).formattedType.replace(/`/g, ''))
      .join(' | ');
  }

  let defaultDesc = '-';
  if (hasDefault) {
    defaultDesc = `\`${JSON.stringify(defaultValue)}\``;
  } else if (isOptional) {
    defaultDesc = '`undefined`';
  } else {
    defaultDesc = '*(Required)*';
  }

  const description = (schema && schema.description) || (s && s.description) || '';

  return {
    typeName,
    formattedType,
    isOptional,
    hasDefault,
    defaultValue,
    defaultDesc,
    description,
  };
}

/**
 * Deterministically generates the Configuration Reference Markdown from RunnerConfigSchema,
 * RunnerAuthSchema, and RunnerLimitsSchema.
 */
export function generateConfigReference(
  configSchema = RunnerConfigSchema,
  authSchema = RunnerAuthSchema,
  limitsSchema = RunnerLimitsSchema,
  serverSchema = ServerConfigSchema,
) {
  const lines = [];

  lines.push('# Configuration Reference (`mantis.config.json`)');
  lines.push('');
  lines.push(
    '> **Note**: This reference is automatically generated from `packages/core/src/schema/runner.ts`. Do not edit by hand.',
  );
  lines.push('');
  lines.push(
    'The `mantis.config.json` configuration file controls test execution parameters, safety limits, authentication secrets, and path samples for the Mantis Test Engine.',
  );
  lines.push('');
  lines.push('## Root Configuration Schema');
  lines.push('');
  lines.push('| Key | Type | Default | Description |');
  lines.push('| :--- | :--- | :--- | :--- |');

  const shape = configSchema.shape;
  const sortedKeys = Object.keys(shape).sort();

  for (const key of sortedKeys) {
    const propSchema = shape[key];
    const info = inspectZodProperty(propSchema);

    let typeDesc = info.formattedType;
    if (key === 'auth') {
      typeDesc = '`RunnerAuth`';
    } else if (key === 'limits') {
      typeDesc = '`RunnerLimits`';
    } else if (key === 'server') {
      typeDesc = '`ServerConfig`';
    }

    lines.push(`| \`${key}\` | ${typeDesc} | ${info.defaultDesc} | ${info.description} |`);
  }
  lines.push('');

  lines.push('## `auth` Options (`RunnerAuth`)');
  lines.push('');
  lines.push('| Field | Type | Default | Description |');
  lines.push('| :--- | :--- | :--- | :--- |');

  const authShape = authSchema.shape;
  const authKeys = Object.keys(authShape);
  for (const key of authKeys) {
    const propSchema = authShape[key];
    const info = inspectZodProperty(propSchema);
    lines.push(`| \`${key}\` | ${info.formattedType} | ${info.defaultDesc} | ${info.description} |`);
  }
  lines.push('');

  lines.push('## `limits` Options (`RunnerLimits`)');
  lines.push('');
  lines.push('| Field | Type | Default | Description |');
  lines.push('| :--- | :--- | :--- | :--- |');

  const limitsShape = limitsSchema.shape;
  const limitsKeys = Object.keys(limitsShape);
  for (const key of limitsKeys) {
    const propSchema = limitsShape[key];
    const info = inspectZodProperty(propSchema);
    let defaultText = info.defaultDesc;
    if (key === 'maxResponseBytes' && info.defaultValue === 1048576) {
      defaultText = '`1048576` (1MB)';
    }
    lines.push(`| \`${key}\` | ${info.formattedType} | ${defaultText} | ${info.description} |`);
  }
  lines.push('');

  lines.push('## `server` Options (`ServerConfig`)');
  lines.push('');
  lines.push('| Field | Type | Default | Description |');
  lines.push('| :--- | :--- | :--- | :--- |');

  const serverShape = serverSchema.shape;
  const serverKeys = Object.keys(serverShape);
  for (const key of serverKeys) {
    const propSchema = serverShape[key];
    const info = inspectZodProperty(propSchema);
    lines.push(`| \`${key}\` | ${info.formattedType} | ${info.defaultDesc} | ${info.description} |`);
  }
  lines.push('');

  return lines.join('\n') + '\n';
}

/**
 * Deterministically generates the Findings and Rule Reference Markdown from DIAGNOSTICS_REGISTRY,
 * BUILTIN_ORACLES, and CROSS_ANALYSIS_RULES.
 */
export function generateFindingsAndRulesReference(
  diagnosticsRegistry = DIAGNOSTICS_REGISTRY,
  oracles = BUILTIN_ORACLES,
  crossAnalysisRules = CROSS_ANALYSIS_RULES,
) {
  const lines = [];

  lines.push('# Findings and Rule Reference');
  lines.push('');
  lines.push(
    '> **Note**: This reference is automatically generated from `packages/core/src/schema/diagnostics.ts`, `packages/core/src/oracles/index.ts`, and `packages/core/src/analysis/cross-analysis.ts`. Do not edit by hand.',
  );
  lines.push('');
  lines.push(
    'This document catalogs all static analysis diagnostics and runtime test oracle rules evaluated by Mantis.',
  );
  lines.push('');

  lines.push('## 1. Static Analysis Diagnostics');
  lines.push('');
  lines.push(
    'Diagnostics are emitted during AST code scanning when encountering non-fatal syntax, unresolvable imports, dynamic route expressions, or unmounted routers.',
  );
  lines.push('');
  lines.push('| Code | Title | Default Severity | Description |');
  lines.push('| :--- | :--- | :---: | :--- |');

  const diagKeys = Object.keys(diagnosticsRegistry).sort();
  for (const code of diagKeys) {
    const diag = diagnosticsRegistry[code];
    const desc = diag.description || '';
    lines.push(`| \`${diag.code}\` | ${diag.title} | \`${diag.defaultSeverity}\` | ${desc} |`);
  }
  lines.push('');

  lines.push('## 2. Response Oracles & Findings Rules');
  lines.push('');
  lines.push(
    'Oracles evaluate HTTP test results against the static API Model and expected contracts, emitting code-linked findings.',
  );
  lines.push('');
  lines.push('| Rule ID | Category | Severity | Default Confidence | Description |');
  lines.push('| :--- | :--- | :---: | :---: | :--- |');

  // Derive rules directly from registered oracle plugins (oracle.rules)
  const rules = [];
  for (const oracle of oracles) {
    if (oracle.rules && Array.isArray(oracle.rules)) {
      for (const rule of oracle.rules) {
        rules.push(rule);
      }
    } else {
      // Fallback if a custom oracle does not define a rules array
      rules.push({
        ruleId: oracle.id,
        category: 'Runtime Oracle',
        defaultSeverity: 'warning',
        defaultConfidence: 'medium',
        description: oracle.name || '',
      });
    }
  }

  // Include rules from cross-analysis source of truth
  const caRulesList = Array.isArray(crossAnalysisRules)
    ? crossAnalysisRules
    : Object.values(crossAnalysisRules);

  for (const caRule of caRulesList) {
    rules.push(caRule);
  }

  rules.sort((a, b) => a.ruleId.localeCompare(b.ruleId));

  for (const r of rules) {
    const severity = r.defaultSeverity || r.severity;
    const confidence = r.defaultConfidence || r.confidence;
    lines.push(
      `| \`${r.ruleId}\` | ${r.category} | \`${severity}\` | \`${confidence}\` | ${r.description} |`,
    );
  }
  lines.push('');

  return lines.join('\n') + '\n';
}

export function writeGeneratedReferences(targetDir = path.join(repoRoot, 'docs/generated')) {
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, 'cli-reference.md'), generateCliReference(), 'utf-8');
  fs.writeFileSync(path.join(targetDir, 'config-reference.md'), generateConfigReference(), 'utf-8');
  fs.writeFileSync(
    path.join(targetDir, 'findings-and-rules-reference.md'),
    generateFindingsAndRulesReference(),
    'utf-8',
  );
}

// When executed directly as a script
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeGeneratedReferences();
  console.log('✓ Generated references successfully updated in docs/generated/');
}
