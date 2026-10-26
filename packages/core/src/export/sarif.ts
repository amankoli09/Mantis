import type { ApiModel } from '../schema/model.js';
import type { Report } from '../schema/test-engine.js';
import { DIAGNOSTICS_REGISTRY } from '../schema/diagnostics.js';
import { BUILTIN_ORACLES } from '../oracles/index.js';
import { CROSS_ANALYSIS_RULES } from '../schema/finding-rules.js';
import { DIFF_RISK_REGISTRY, type ApiModelDiff } from '../diff/types.js';
import {
  computeFindingFingerprint,
  computeDiagnosticFingerprint,
  computeDiffRiskFingerprint,
  normalizeRelativeFilePath,
} from '../baseline/fingerprint.js';

export interface SarifPhysicalLocation {
  artifactLocation: {
    uri: string;
    uriBaseId?: string;
  };
  region?: {
    startLine: number;
    startColumn?: number;
  };
}

export interface SarifLocation {
  physicalLocation: SarifPhysicalLocation;
}

export interface SarifRule {
  id: string;
  name: string;
  shortDescription: {
    text: string;
  };
  fullDescription?: {
    text: string;
  };
  helpUri?: string;
  defaultConfiguration: {
    level: 'error' | 'warning' | 'note';
  };
}

export interface SarifResult {
  ruleId: string;
  level: 'error' | 'warning' | 'note';
  message: {
    text: string;
  };
  locations?: SarifLocation[];
  partialFingerprints?: Record<string, string>;
}

export interface SarifRun {
  tool: {
    driver: {
      name: string;
      version: string;
      informationUri: string;
      rules: SarifRule[];
    };
  };
  results: SarifResult[];
}

export interface SarifLog {
  $schema: string;
  version: '2.1.0';
  runs: SarifRun[];
}

export interface SarifExportOptions {
  projectRoot?: string;
  rootPrefix?: string;
  toolVersion?: string;
  toolName?: string;
  docsBaseUrl?: string;
}

const DEFAULT_DOCS_URL = 'https://mantis-api.dev/docs/findings-and-rules-reference.html';

/**
 * Maps Mantis diagnostic, finding, or diff severity to SARIF level.
 * - error -> error
 * - warning -> warning
 * - info -> note
 */
export function mapSeverityToSarifLevel(severity: 'error' | 'warning' | 'info' | string): 'error' | 'warning' | 'note' {
  switch (severity) {
    case 'error':
      return 'error';
    case 'warning':
      return 'warning';
    case 'info':
    default:
      return 'note';
  }
}

/**
 * Builds a catalog of all known Mantis rules from registries.
 */
function buildRuleRegistry(docsBaseUrl = DEFAULT_DOCS_URL): Map<string, SarifRule> {
  const map = new Map<string, SarifRule>();

  // 1. Static AST diagnostics
  for (const [code, diag] of Object.entries(DIAGNOSTICS_REGISTRY)) {
    map.set(code, {
      id: code,
      name: diag.title,
      shortDescription: { text: diag.title },
      fullDescription: { text: diag.description },
      helpUri: `${docsBaseUrl}#${code.toLowerCase()}`,
      defaultConfiguration: {
        level: mapSeverityToSarifLevel(diag.defaultSeverity),
      },
    });
  }

  // 2. Builtin runtime oracles
  for (const oracle of BUILTIN_ORACLES) {
    if (oracle.rules) {
      for (const rule of oracle.rules) {
        map.set(rule.ruleId, {
          id: rule.ruleId,
          name: rule.ruleId,
          shortDescription: { text: rule.ruleId },
          fullDescription: { text: rule.description },
          helpUri: `${docsBaseUrl}#${rule.ruleId.toLowerCase().replace(/[^a-z0-9_-]/g, '')}`,
          defaultConfiguration: {
            level: mapSeverityToSarifLevel(rule.defaultSeverity),
          },
        });
      }
    }
  }

  // 3. Cross-analysis rules
  for (const [ruleId, def] of Object.entries(CROSS_ANALYSIS_RULES)) {
    map.set(ruleId, {
      id: ruleId,
      name: ruleId,
      shortDescription: { text: ruleId },
      fullDescription: { text: def.description },
      helpUri: `${docsBaseUrl}#${ruleId.toLowerCase().replace(/[^a-z0-9_-]/g, '')}`,
      defaultConfiguration: {
        level: mapSeverityToSarifLevel(def.defaultSeverity),
      },
    });
  }

  // 4. Git diff risk rules from DIFF_RISK_REGISTRY
  for (const [code, r] of Object.entries(DIFF_RISK_REGISTRY)) {
    map.set(code, {
      id: code,
      name: r.title,
      shortDescription: { text: r.title },
      fullDescription: { text: r.description },
      helpUri: `${docsBaseUrl}#${code.toLowerCase()}`,
      defaultConfiguration: {
        level: mapSeverityToSarifLevel(r.severity),
      },
    });
  }

  return map;
}

/**
 * Generates SARIF v2.1.0 document from static ApiModel diagnostics.
 */
export function generateSarifFromModel(model: ApiModel, options: SarifExportOptions = {}): SarifLog {
  const ruleCatalog = buildRuleRegistry(options.docsBaseUrl);
  const usedRules = new Map<string, SarifRule>();
  const results: SarifResult[] = [];

  for (const diag of model.diagnostics) {
    const level = mapSeverityToSarifLevel(diag.severity);
    const rule = ruleCatalog.get(diag.code) || {
      id: diag.code,
      name: diag.code,
      shortDescription: { text: diag.message },
      defaultConfiguration: { level },
    };
    usedRules.set(diag.code, rule);

    const fingerprint = computeDiagnosticFingerprint(diag, options.projectRoot);
    const result: SarifResult = {
      ruleId: diag.code,
      level,
      message: {
        text: diag.message,
      },
      partialFingerprints: {
        'mantisFingerprint/v1': fingerprint,
      },
    };

    if (diag.file && typeof diag.line === 'number' && diag.line > 0) {
      const relPath = normalizeRelativeFilePath(diag.file, options.projectRoot);
      result.locations = [
        {
          physicalLocation: {
            artifactLocation: {
              uri: relPath,
              uriBaseId: '%SRCROOT%',
            },
            region: {
              startLine: diag.line,
              startColumn: diag.column && diag.column > 0 ? diag.column : 1,
            },
          },
        },
      ];
    }

    results.push(result);
  }

  return assembleSarifLog(results, Array.from(usedRules.values()), options);
}

/**
 * Generates SARIF v2.1.0 document from runtime test Report findings.
 */
export function generateSarifFromReport(report: Report, options: SarifExportOptions = {}): SarifLog {
  const ruleCatalog = buildRuleRegistry(options.docsBaseUrl);
  const usedRules = new Map<string, SarifRule>();
  const results: SarifResult[] = [];

  const findings = report.findings || [];
  for (const finding of findings) {
    const level = mapSeverityToSarifLevel(finding.severity);
    const rule = ruleCatalog.get(finding.ruleId) || {
      id: finding.ruleId,
      name: finding.ruleId,
      shortDescription: { text: finding.message },
      defaultConfiguration: { level },
    };
    usedRules.set(finding.ruleId, rule);

    const fingerprint = computeFindingFingerprint(finding);
    const messageText = finding.endpointId
      ? `[${finding.endpointId}] ${finding.message}`
      : finding.message;

    const result: SarifResult = {
      ruleId: finding.ruleId,
      level,
      message: {
        text: messageText,
      },
      partialFingerprints: {
        'mantisFingerprint/v1': fingerprint,
      },
    };

    if (finding.source && finding.source.file && typeof finding.source.line === 'number' && finding.source.line > 0) {
      const relPath = normalizeRelativeFilePath(finding.source.file, options.projectRoot);
      result.locations = [
        {
          physicalLocation: {
            artifactLocation: {
              uri: relPath,
              uriBaseId: '%SRCROOT%',
            },
            region: {
              startLine: finding.source.line,
              startColumn: 1,
            },
          },
        },
      ];
    }

    results.push(result);
  }

  return assembleSarifLog(results, Array.from(usedRules.values()), options);
}

/**
 * Generates SARIF v2.1.0 document from ApiModelDiff risk flags.
 */
export function generateSarifFromDiff(diff: ApiModelDiff, options: SarifExportOptions = {}): SarifLog {
  const ruleCatalog = buildRuleRegistry(options.docsBaseUrl);
  const usedRules = new Map<string, SarifRule>();
  const results: SarifResult[] = [];

  for (const flag of diff.riskFlags) {
    const level = mapSeverityToSarifLevel(flag.severity);
    const rule = ruleCatalog.get(flag.code) || {
      id: flag.code,
      name: flag.code,
      shortDescription: { text: flag.message },
      defaultConfiguration: { level },
    };
    usedRules.set(flag.code, rule);

    const fingerprint = computeDiffRiskFingerprint(flag, options.projectRoot);
    const result: SarifResult = {
      ruleId: flag.code,
      level,
      message: {
        text: `[${flag.method} ${flag.path}] ${flag.message}`,
      },
      partialFingerprints: {
        'mantisFingerprint/v1': fingerprint,
      },
    };

    if (flag.source && flag.source.file && typeof flag.source.line === 'number' && flag.source.line > 0) {
      let relPath = normalizeRelativeFilePath(flag.source.file, options.projectRoot);
      if (options.rootPrefix && options.rootPrefix !== '.' && !relPath.startsWith(options.rootPrefix)) {
        relPath = `${options.rootPrefix.replace(/\/$/, '')}/${relPath.replace(/^\//, '')}`;
      }
      result.locations = [
        {
          physicalLocation: {
            artifactLocation: {
              uri: relPath,
              uriBaseId: '%SRCROOT%',
            },
            region: {
              startLine: flag.source.line,
              startColumn: 1,
            },
          },
        },
      ];
    }

    results.push(result);
  }

  return assembleSarifLog(results, Array.from(usedRules.values()), options);
}

function assembleSarifLog(results: SarifResult[], rules: SarifRule[], options: SarifExportOptions): SarifLog {
  // Sort rules deterministically by id
  rules.sort((a, b) => a.id.localeCompare(b.id));

  return {
    $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: options.toolName || 'Mantis',
            version: options.toolVersion || '0.1.0',
            informationUri: 'https://github.com/amankoli09/Mantis',
            rules,
          },
        },
        results,
      },
    ],
  };
}
