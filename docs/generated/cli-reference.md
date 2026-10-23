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
| **`2`** | **Usage / Safety / Config Error** | Missing CLI arguments, invalid configuration, Host Guard violation, or unconfirmed destructive execution. |
| **`3`** | **Internal Error** | Unhandled internal runtime exception. |

## Commands

### `mantis diff <fileA> <fileB>`

Compare two ApiModels or two Reports

#### Arguments

| Argument | Description | Required |
| :--- | :--- | :---: |
| `fileA` | Baseline ApiModel or Report JSON | Yes |
| `fileB` | Target ApiModel or Report JSON | Yes |

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--json` | Output Diff JSON | - |
| `--out <file>` | Write output to file | - |

### `mantis init`

Generate starter mantis.config.json configuration

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--out <file>` | Custom configuration output file path | - |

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

### `mantis scan <path>`

Statically scan an Express codebase and produce an ApiModel

#### Arguments

| Argument | Description | Required |
| :--- | :--- | :---: |
| `path` | Path to backend application root directory | Yes |

#### Options

| Option | Description | Default |
| :--- | :--- | :--- |
| `--json` | Output raw ApiModel JSON | - |
| `--openapi` | Export OpenAPI 3.0 specification JSON | - |
| `--out <file>` | Write output to file | - |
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
| `--allow-destructive` | Permit destructive mutation effects (DELETE) | - |
| `--allow-remote` | Allow testing non-local URLs | - |
| `--allow-write` | Permit write mutation effects | - |
| `--base-url <url>` | Override target API base URL | - |
| `--config <file>` | Path to mantis.config.json | - |
| `--dry-run` | Generate test plan and exit without sending HTTP requests | - |
| `--fail-on <severity>` | Fail exit threshold (error, warning, info) | - |
| `--html` | Output standalone HTML Report | - |
| `--json` | Output Report JSON | - |
| `--min-confidence <level>` | Minimum finding confidence to report (low, medium, high) | `"medium"` |
| `--out <file>` | Write output to file | - |
| `--yes` | Confirm destructive executions without prompting | - |

