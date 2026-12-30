# CLI Reference (`mantis`)

> **Note**: This reference is automatically generated from `packages/cli/src/cli.ts`. Do not edit by hand.

Mantis — Evidence-backed API Model extractor and safety-first runtime test engine

## Global Options

| Option | Description |
| :--- | :--- |
| `--debug` | Print stack traces on internal errors |
| `--no-color` | Disable colored terminal output |
| `-V, --version` | output the version number |

## Exit Codes

| Exit Code | Meaning | Details |
| :---: | :--- | :--- |
| **`0`** | **Success / Clean** | All tests passed clean, static scan succeeded, or findings below configured threshold. |
| **`1`** | **Findings / Failures** | Runtime tests identified contract violations meeting or exceeding `--fail-on` threshold. |
| **`2`** | **Usage / Safety / Config / Network Error** | Missing CLI arguments, invalid configuration, Host Guard violation, target unreachable, circuit breaker trip, or unconfirmed destructive execution. |
| **`3`** | **Internal Error** | Unhandled internal runtime exception. |

## Commands

### `mantis audit [path]`

Statically audit API endpoints and middleware authentication chains

#### Arguments

| Argument | Description | Required |
| :--- | :--- | :---: |
| `path` | Path to backend application root directory | No |

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--config <file>` | Path to custom mantis.config.json configuration file | - |
| `--fail-on <condition>` | Fail with exit code 1 if condition is met (e.g. review-first) | - |
| `--json` | Output report as machine-readable JSON | - |
| `--markdown` | Output report as Markdown | - |
| `--out <file>` | Write audit report to designated file path | - |

### `mantis baseline`

Manage baselines of accepted legacy findings and diagnostics

### `mantis bundle [path]`

Generate sanitized, zero-network debug bundle for issue reports

#### Arguments

| Argument | Description | Required |
| :--- | :--- | :---: |
| `path` |  | No |

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--anonymize` | Anonymize route paths and parameter names | - |
| `--finding <id>` | Include sanitized request/response excerpt for a finding | - |
| `--out <file>` | Custom output file path (both .json and .md will be created) | - |
| `--session <file>` | Specify recorded session file to read finding from | - |
| `-y, --yes` | Confirm bundle generation without interactive prompt | - |

### `mantis check-spec <specFile> [path]`

Compare an OpenAPI 3.x specification file against the codebase

#### Arguments

| Argument | Description | Required |
| :--- | :--- | :---: |
| `specFile` | Path to OpenAPI specification file (JSON or YAML) | Yes |
| `path` | Path to backend application root directory | No |

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--baseline <file>` | Custom baseline file path (default: .mantis/baseline.json) | - |
| `--fail-on <severity>` | Fail exit threshold (error, warning, info) | - |
| `--json` | Output findings as JSON | - |
| `--markdown` | Output findings as Markdown report | - |
| `--no-baseline` | Do not filter findings using baseline | - |
| `--out <file>` | Write output to designated file path | - |
| `--server-base-path <url>` | Override or specify OpenAPI server base path | - |

### `mantis ci-report`

Internal helper command for GitHub Actions PR reporting

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--annotation-cap <number>` | Maximum inline annotations to emit (default: 10) | - |
| `--base-model <file>` | Path to base ApiModel JSON file | - |
| `--base-ref <ref>` | Base Git ref label | - |
| `--diff <file>` | Path to ApiModelDiff JSON file | - |
| `--github-token <token>` | GitHub API authentication token | - |
| `--head-model <file>` | Path to head ApiModel JSON file | - |
| `--head-ref <ref>` | Head Git ref label | - |
| `--is-fork` | Flag indicating head repository is a fork (read-only token) | - |
| `--issue-number <num>` | Pull request number | - |
| `--no-annotations` | Disable workflow command annotations | - |
| `--no-comment` | Disable PR comment | - |
| `--repository <owner/repo>` | GitHub repository name | - |
| `--root-prefix <path>` | Prefix prepended to source file paths in annotations | - |
| `--sarif <file>` | Output filepath for SARIF static analysis export | - |
| `--step-summary <file>` | Override GITHUB_STEP_SUMMARY output path | - |
| `--test-report <file>` | Path to runtime test report JSON file | - |

### `mantis debug`

Debug utilities and diagnostic bundle generator

### `mantis diff [base] [head]`

Compare API changes between two Git refs or two JSON files

#### Arguments

| Argument | Description | Required |
| :--- | :--- | :---: |
| `base` | Baseline Git ref, branch, SHA, tag, or baseline JSON file | No |
| `head` | Target Git ref, branch, SHA, tag, or target JSON file (defaults to working tree) | No |

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--base-model <file>` | Path to baseline ApiModel JSON file | - |
| `--fail-on <condition>` | Fail exit threshold (breaking, security, reliability, error, warning, any) | - |
| `--html` | Output standalone HTML Diff Report (file-based diff) | - |
| `--json` | Output Diff JSON | - |
| `--markdown` | Output Diff as GitHub-ready Markdown for PR comments | - |
| `--out <file>` | Write output to designated file path | - |
| `--root <path>` | Subfolder path inside repository root (for monorepos) | - |
| `--sarif <file>` | Output findings as SARIF 2.1.0 JSON | - |

### `mantis export [path]`

Export scanned API map to Postman Collection v2.1, .http, or OpenAPI 3.0 specification

#### Arguments

| Argument | Description | Required |
| :--- | :--- | :---: |
| `path` | Path to backend application root directory | No |

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--base-url <url>` | Override target API base URL | - |
| `--format <format>` | Export format (postman, http, openapi) | - |
| `--out <file>` | Write exported artifact to designated file path | - |
| `--title <title>` | Override collection/specification title | - |

### `mantis import-routes <file>`

Convert a runtime route inventory to an OpenAPI file

#### Arguments

| Argument | Description | Required |
| :--- | :--- | :---: |
| `file` | JSON route inventory | Yes |

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--format <format>` | Inventory format, laravel or generic | - |
| `--out <file>` | New OpenAPI output file | - |

### `mantis init`

Generate starter mantis.config.json configuration

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--out <file>` | Custom configuration output file path | - |

### `mantis open [path]`

Open interactive terminal user interface (alias of ui)

#### Arguments

| Argument | Description | Required |
| :--- | :--- | :---: |
| `path` | Path to backend application root directory | No |

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--adapter <name>` | Select a source adapter explicitly | - |
| `--base-url <url>` | Override target API base URL | - |
| `--spec <file>` | Explore a local OpenAPI document | - |

### `mantis pin [targetOrSubcommand] [extraArg]`

Pin a finding as a permanent regression test, or manage existing pins

#### Arguments

| Argument | Description | Required |
| :--- | :--- | :---: |
| `targetOrSubcommand` |  | No |
| `extraArg` |  | No |

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--all` | Pin all findings in session | - |
| `--json` | Output as JSON | - |
| `--session <file>` | Session or report JSON file containing findings | - |
| `--state <state>` | Initial pin state (failing or fixed) | `"failing"` |

### `mantis report [session]`

Re-render a recorded test session or report without network traffic

#### Arguments

| Argument | Description | Required |
| :--- | :--- | :---: |
| `session` | Session ID or path to recorded session/report JSON file | No |

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--html` | Output standalone HTML Report | - |
| `--json` | Output Report JSON | - |
| `--min-confidence <level>` | Minimum finding confidence to report (low, medium, high) | `"medium"` |
| `--out <file>` | Write output to file | - |

### `mantis scan [path]`

Statically scan a supported API codebase

#### Arguments

| Argument | Description | Required |
| :--- | :--- | :---: |
| `path` | Path to backend application root directory | No |

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--adapter <name>` | Select a source adapter explicitly | - |
| `--baseline <file>` | Custom baseline file path (default: .mantis/baseline.json) | - |
| `--json` | Output raw ApiModel JSON | - |
| `--no-baseline` | Do not filter findings using baseline | - |
| `--openapi` | Export OpenAPI 3.0 specification JSON | - |
| `--out <file>` | Write output to file | - |
| `--sarif <file>` | Output findings as SARIF 2.1.0 JSON | - |
| `--spec <file>` | Read a local OpenAPI document instead of source code | - |
| `--verbose` | Show detailed parameter types and provenances | - |

### `mantis test [path]`

Execute safe runtime tests against target API

#### Arguments

| Argument | Description | Required |
| :--- | :--- | :---: |
| `path` | Path to backend application root directory | No |

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--adapter <name>` | Select a source adapter explicitly | - |
| `--allow-destructive` | Permit destructive mutation effects (DELETE) | - |
| `--allow-remote` | Allow testing non-local URLs | - |
| `--allow-write` | Permit write mutation effects | - |
| `--base-url <url>` | Override target API base URL | - |
| `--baseline <file>` | Custom baseline file path (default: .mantis/baseline.json) | - |
| `--config <file>` | Path to mantis.config.json | - |
| `--dry-run` | Generate test plan and exit without sending HTTP requests | - |
| `--fail-on <severity>` | Fail exit threshold (error, warning, info) | - |
| `--html` | Output standalone HTML Report | - |
| `--json` | Output Report JSON | - |
| `--min-confidence <level>` | Minimum finding confidence to report (low, medium, high) | `"medium"` |
| `--no-baseline` | Do not filter findings using baseline | - |
| `--out <file>` | Write output to file | - |
| `--pins` | Replay regression pins from .mantis/pins/ and report regressions | - |
| `--sarif <file>` | Output findings as SARIF 2.1.0 JSON | - |
| `--spec <file>` | Test operations from a local OpenAPI document | - |
| `--yes` | Confirm destructive executions without prompting | - |

### `mantis ui [path]`

Open interactive terminal user interface

#### Arguments

| Argument | Description | Required |
| :--- | :--- | :---: |
| `path` | Path to backend application root directory | No |

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--adapter <name>` | Select a source adapter explicitly | - |
| `--base-url <url>` | Override target API base URL | - |
| `--spec <file>` | Explore a local OpenAPI document | - |

