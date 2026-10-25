# Mantis CLI Reference (`mantis`)

Mantis provides a unified command-line interface (`mantis`) for evidence-backed static API extraction and safety-first runtime contract testing of Express backend services.

The CLI package (`@mantis/cli`) parses arguments, validates configuration against Host Guard safety policies, delegates analysis to `@mantis/adapter-express` and `@mantis/runner`, and formats findings for both interactive developer terminals and automated CI/CD pipelines.

---

## Global Options

| Option          | Description                                                                                                                                   |
| :-------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| `--no-color`    | Disables ANSI colored terminal output. Also automatically respected if the `NO_COLOR` environment variable is present or stdout is not a TTY. |
| `--debug`       | Prints full error stack traces on unhandled errors.                                                                                           |
| `-V, --version` | Outputs current Mantis version (`0.1.0`).                                                                                                     |
| `-h, --help`    | Displays usage summary and available options.                                                                                                 |

---

## Exit Codes

Mantis returns deterministic, standard exit codes for script and CI gating:

| Exit Code | Meaning                           | Examples                                                                                                                                                                                                                        |
| :-------: | :-------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
|  **`0`**  | **Success / Clean**               | All tests passed; clean static scan; or findings are below the configured `--fail-on` threshold.                                                                                                                                |
|  **`1`**  | **Findings / Failures**           | Runtime tests executed and produced findings meeting or exceeding `--fail-on` threshold, or the target service returned 500 on valid baseline inputs.                                                                           |
|  **`2`**  | **Usage / Safety / Config Error** | Missing CLI arguments, invalid `mantis.config.json`, Host Guard violation (remote URL without `--allow-remote`), unconfirmed destructive mutations without `--allow-destructive` / `--yes`, or atomic file collision in `init`. |
|  **`3`**  | **Internal Error**                | Unhandled runtime exception or internal crash.                                                                                                                                                                                  |

---

## Commands

> Note: Inside this workspace repository, invoke commands with `pnpm mantis <command>`. When installed globally or as a project devDependency, invoke with `npx mantis <command>` or `mantis <command>`.

---

### 1. `mantis scan <path>`

Statically scans an Express backend codebase and generates an `ApiModel` containing extracted routes, parameter types, Zod schemas, auth requirements, and source code provenances without running application code.

```bash
pnpm mantis scan ./backend
```

#### Arguments:

- `<path>`: Path to the target backend application root directory.

#### Options:

| Flag                | Description                                                                         |
| :------------------ | :---------------------------------------------------------------------------------- |
| `--json`            | Output raw JSON conforming to the `ApiModel` schema (`v1.2.0`).                     |
| `--openapi`         | Export an OpenAPI 3.0 specification JSON generated from the static model.           |
| `--out <file>`      | Write terminal output, JSON, or OpenAPI spec to the designated file.                |
| `--verbose`         | Display detailed parameter inference types, locations, and source line provenances. |
| `--baseline <file>` | Custom baseline JSON file to suppress known diagnostics (defaults to `.mantis/baseline.json`). |
| `--no-baseline`     | Disable baseline filtering and report all diagnostics.                              |

#### Example:

```bash
# Scan and view human-readable route inventory
pnpm mantis scan ./fixtures/simple --verbose

# Export OpenAPI 3.0 definition for external tooling
pnpm mantis scan ./fixtures/simple --openapi --out openapi.json
```

---

### 2. `mantis test [path]`

Plans and executes safe runtime contract tests against a running backend API instance.

```bash
pnpm mantis test ./backend --base-url http://127.0.0.1:3000
```

#### Arguments:

- `[path]`: Path to the backend application root (defaults to `.`).

#### Options:

| Flag                       | Description                                                                                                                                                               |
| :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--config <file>`          | Path to custom `mantis.config.json` configuration file.                                                                                                                   |
| `--base-url <url>`         | Override the target API base URL (e.g. `http://127.0.0.1:3000`).                                                                                                          |
| `--dry-run`                | Generate the test plan and display planned cases without sending any HTTP requests.                                                                                       |
| `--allow-write`            | Permit executing `write` mutation endpoints (`POST`, `PUT`, `PATCH`).                                                                                                     |
| `--allow-destructive`      | Permit executing `destructive` mutation endpoints (`DELETE`). In interactive terminals, prompts for confirmation; in non-interactive / CI environments, requires `--yes`. |
| `--allow-remote`           | Permit testing non-loopback URLs, disabling the Host Guard local-only restriction.                                                                                        |
| `--yes`                    | Automatically confirm destructive executions without interactive prompting.                                                                                               |
| `--fail-on <severity>`     | Severity threshold for exit code 1 (`error`, `warning`, `info`). Default triggers on any finding.                                                                         |
| `--min-confidence <level>` | Minimum finding confidence to report (`low`, `medium`, `high`). Defaults to `medium`.                                                                                     |
| `--json`                   | Output machine-readable `Report` JSON.                                                                                                                                    |
| `--html`                   | Output standalone, zero-dependency HTML report.                                                                                                                           |
| `--out <file>`             | Write output to the designated file path.                                                                                                                                 |
| `--baseline <file>`        | Custom baseline JSON file to suppress known findings (defaults to `.mantis/baseline.json`).                                                                              |
| `--no-baseline`            | Disable baseline filtering and report all findings.                                                                                                                       |
| `--pins`                   | Replay permanent regression pins from `.mantis/pins/` and report regressions.                                                                                             |

#### Examples:

```bash
# 1. Dry run verification (0 network requests executed)
pnpm mantis test ./fixtures/simple --dry-run --base-url http://127.0.0.1:3000

# 2. Safe execution (read-only by default)
pnpm mantis test ./fixtures/simple --base-url http://127.0.0.1:3000

# 3. High-confidence CI test gate with standalone HTML report
pnpm mantis test ./fixtures/simple \
  --base-url http://127.0.0.1:3000 \
  --min-confidence high \
  --fail-on error \
  --html --out mantis-report.html

# 4. Replay committed regression pins in CI
pnpm mantis test --pins --base-url http://127.0.0.1:3000
```

---

### 3. `mantis report [session]`

Re-evaluates and displays findings from a recorded test session or report using pure oracles with **zero network traffic**.

```bash
pnpm mantis report
```

#### Arguments:

- `[session]`: Session ID (e.g. `f28a9b2c-...`) or path to a recorded session JSON file in `.mantis/sessions/`. If omitted, Mantis automatically loads the most recent session.

#### Options:

| Flag                       | Description                                                                           |
| :------------------------- | :------------------------------------------------------------------------------------ |
| `--json`                   | Output re-evaluated report as machine-readable JSON.                                  |
| `--html`                   | Output re-evaluated report as standalone HTML.                                        |
| `--out <file>`             | Write replayed report to the designated file path.                                    |
| `--min-confidence <level>` | Minimum finding confidence to report (`low`, `medium`, `high`). Defaults to `medium`. |

#### Example:

```bash
pnpm mantis report .mantis/sessions/latest.json --min-confidence high --html --out report.html
```

---

### 4. `mantis diff [base] [head]`

Answers: *"What did this branch do to the API surface, and is any of it risky?"*

Compares the API surface between two Git references (branch, tag, SHA, `HEAD~1`) or between a base ref and the current working tree. It can also compare two `ApiModel` JSON files or two `Report` JSON files.

Base refs are safely materialized into an isolated temporary directory via `git archive`; the user's working tree, index, HEAD, and repository configuration are **never modified**.

```bash
# Compare main branch against current working tree
pnpm mantis diff main

# Compare two branches or commits with GitHub PR Markdown output
pnpm mantis diff main feat/new-auth --markdown

# Compare against a baseline ApiModel file with failure threshold
pnpm mantis diff --base-model baseline.json --fail-on breaking
```

#### Arguments:

- `[base]`: Baseline Git ref (`main`, `v1.0.0`, `HEAD~1`, SHA) or baseline JSON file.
- `[head]`: Target Git ref (`feat/branch`, SHA) or target JSON file. Defaults to the **current working tree** when omitted.

#### Options:

| Flag | Description |
| :--- | :--- |
| `--json` | Output structured diff comparison in machine-readable JSON format. |
| `--markdown` | Output GitHub-ready Markdown report suitable for PR comments. |
| `--html` | Output diff comparison as standalone visual HTML report (file-based diff). |
| `--out <file>` | Write diff output to designated file path. |
| `--base-model <file>` | Path to baseline `ApiModel` JSON file instead of extracting from a Git ref. |
| `--root <path>` | Subfolder path inside repository root (for monorepos). |
| `--fail-on <condition>` | Exit with code 1 if matching risk is found (`breaking`, `security`, `reliability`, `error`, `warning`, `any`). |

#### Risk Flag Detection (`MT-D001` - `MT-D005`):

- **`MT-D001` (Breaking / Error)**: Route removed (breaking client contract).
- **`MT-D002` (Breaking / Error)**: Parameter added as required or existing parameter became required.
- **`MT-D003` (Security / Error)**: Authentication relaxed (`authenticated → none`) or auth middleware moved below a route.
- **`MT-D004` (Security / Warning)**: Endpoint side-effect escalated (`read → write` or `write → destructive`).
- **`MT-D005` (Reliability / Warning)**: Endpoint confidence degraded (`confirmed → uncertain`).

---

### 5. `mantis init`

Generates a starter `mantis.config.json` configuration file with recommended safety defaults.

```bash
pnpm mantis init
```

#### Options:

| Flag           | Description                                                                      |
| :------------- | :------------------------------------------------------------------------------- |
| `--out <file>` | Designate a custom configuration file path (defaults to `./mantis.config.json`). |

> **Atomic Safety Guarantee**: `mantis init` uses the atomic file creation flag (`wx`) and **refuses to overwrite** an existing configuration file, exiting with code 2 to prevent accidental data loss.

---

### 6. `mantis baseline <create|prune> [path]`

Manages finding and diagnostic baselines (`.mantis/baseline.json`) to adopt Mantis on existing legacy codebases without blocking CI on pre-existing issues. See [docs/baseline.md](baseline.md) for the complete 5-step adoption guide and ADR 0010 for fingerprint design.

#### Subcommands:

##### `mantis baseline create [path]`

Runs static scanning and runtime contract tests, captures current findings and diagnostics, and serializes a deterministic, sorted `.mantis/baseline.json` file.

```bash
pnpm mantis baseline create ./backend --base-url http://127.0.0.1:3000
```

###### Options:

| Flag                  | Description                                                                                          |
| :-------------------- | :--------------------------------------------------------------------------------------------------- |
| `--config <file>`     | Custom configuration file path (defaults to `./mantis.config.json`).                                 |
| `--base-url <url>`    | Target API base URL for runtime testing.                                                             |
| `--out <file>`        | Custom output baseline file path (defaults to `<path>/.mantis/baseline.json`).                       |
| `--allow-write`       | Permit executing `write` mutation endpoints (`POST`, `PUT`, `PATCH`).                                 |
| `--allow-destructive` | Permit executing `destructive` mutation endpoints (`DELETE`).                                        |
| `--allow-remote`      | Permit testing non-loopback URLs.                                                                    |
| `--yes`               | Automatically confirm destructive executions without interactive prompting.                          |

##### `mantis baseline prune [path]`

Identifies stale entries in `.mantis/baseline.json` that are now fixed and removes them to prevent baseline bloat.

```bash
pnpm mantis baseline prune ./backend --base-url http://127.0.0.1:3000
```

###### Options:

| Flag               | Description                                                                                   |
| :----------------- | :-------------------------------------------------------------------------------------------- |
| `--config <file>`  | Custom configuration file path.                                                               |
| `--base-url <url>` | Target API base URL for runtime testing.                                                      |
| `--file <file>`    | Baseline JSON file path to prune (defaults to `<path>/.mantis/baseline.json`).                |

---

### 7. `mantis audit [path]`

Performs a purely static security audit of API route exposure and middleware authentication chains without sending any network requests. Produces an actionable pre-release review list highlighting mutating endpoints with no auth evidence found. See [docs/audit.md](audit.md) for the complete reference.

```bash
pnpm mantis audit ./backend
```

#### Arguments:

- `[path]`: Path to the backend application root (defaults to `.`).

#### Options:

| Flag                    | Description                                                                                     |
| :---------------------- | :---------------------------------------------------------------------------------------------- |
| `--config <file>`       | Path to custom `mantis.config.json` configuration file.                                         |
| `--json`                | Output audit report as machine-readable JSON.                                                   |
| `--markdown`            | Output audit report as GitHub-flavored Markdown linking each entry to source file and line.     |
| `--out <file>`          | Write audit report to designated file path.                                                     |
| `--fail-on <condition>` | Gate CI pipeline; currently supports `review-first` (exits 1 if review-first list is non-empty). |

#### Wording Guarantee:
Mantis strictly uses the phrase **"no evidence found"** (never "unprotected" or "has no auth") to describe endpoints lacking positive authentication evidence, avoiding overclaims regarding upstream gateways or proxy authenticators.

---

### 8. `mantis export [path]`

Statically exports the extracted API map into ready-to-use artifacts for request clients: Postman Collection v2.1, `.http` files (VS Code REST Client and JetBrains), and OpenAPI 3.0 specifications. See [docs/export.md](export.md) for full details.

```bash
# Export Postman Collection
pnpm mantis export ./backend --format postman --out ./postman.json

# Export .http file for VS Code REST Client
pnpm mantis export ./backend --format http --out ./api.http

# Export OpenAPI 3.0 specification
pnpm mantis export ./backend --format openapi --out ./openapi.json
```

#### Arguments:

- `[path]`: Path to the backend application root (defaults to `.`).

#### Options:

| Flag | Description |
| :--- | :--- |
| `--format <format>` | Required: `postman`, `http`, or `openapi`. |
| `--out <file>` | Path to destination output file (safely validated). |
| `--base-url <url>` | Override default target API base URL (`http://localhost:3000`). |
| `--title <title>` | Override collection / specification title. |

---

### 9. `mantis check-spec <specFile> [path]`

Statically compares an OpenAPI 3.x specification file (JSON or YAML) against an Express codebase, identifying missing routes, stale routes, method mismatches, unread required parameters, undocumented code parameters, and unsecured endpoints. 100% static: performs zero network calls. See [docs/check-spec.md](check-spec.md) for full details and examples.

```bash
# Compare spec against current directory
pnpm mantis check-spec openapi.yaml

# Output GitHub Markdown report for PRs
pnpm mantis check-spec openapi.yaml --markdown

# Output machine-readable JSON
pnpm mantis check-spec openapi.yaml --json

# Fail CI only if errors are found
pnpm mantis check-spec openapi.yaml --fail-on error
```

#### Arguments:

- `<specFile>`: Path to OpenAPI specification file (JSON or YAML).
- `[path]`: Path to the backend application root (defaults to `.`).

#### Options:

| Flag | Description |
| :--- | :--- |
| `--json` | Output machine-readable JSON format. |
| `--markdown` | Output GitHub-flavored Markdown report. |
| `--out <file>` | Path to destination output file (safely validated). |
| `--fail-on <severity>` | Fail exit code threshold (`error`, `warning`, `info`). |
| `--baseline <file>` | Custom baseline file to suppress accepted legacy findings. |
| `--no-baseline` | Bypass baseline filtering and report all discrepancies. |
| `--server-base-path <url>` | Override or specify OpenAPI server base path. |

---

### 10. `mantis pin [findingId]`

Freezes a finding from runtime testing into a permanent, replayable regression test committed to Git (`.mantis/pins/<fingerprint>.json`).

```bash
# Pin finding by fingerprint from latest session
pnpm mantis pin b5c16d71ed97021a

# List all committed regression pins
pnpm mantis pin list

# Prune pins that have been verified as fixed
pnpm mantis pin prune

# Remove a specific pin
pnpm mantis pin remove b5c16d71ed97021a
```

#### Arguments:

- `[findingId]`: Fingerprint or identifier of the finding to pin.
- `[subcommand]`: `list`, `prune`, `remove <fingerprint>`.

#### Options:

| Flag | Description |
| :--- | :--- |
| `--session <file>` | Path to specific recorded session or report JSON file. |
| `--all` | Pin all findings from the designated session. |
| `--json` | Output pin list in machine-readable JSON format. |
| `--state <state>` | Initial pin state (`failing` or `fixed`). |

> **Secret Redaction**: Pins committed to Git strictly sanitize all authorization credentials, cookies, and secret payload values, replacing them with template references (e.g. `{{AUTH_TOKEN}}`).

---

### 11. `mantis bundle [path]`

Generates a sanitized, zero-network debug bundle (`.json` and `.md`) to assist in reporting bugs, false positives, or missed routes.

```bash
# Generate bundle with interactive preview & confirmation
pnpm mantis bundle .

# Generate bundle with anonymized route paths and field names
pnpm mantis bundle . --anonymize

# Headless / CI mode (bypass interactive confirmation prompt)
pnpm mantis bundle . --yes --out ./debug-bundle
```

#### Arguments:

- `[path]`: Path to backend application root directory (defaults to `.`).

#### Options:

| Flag | Description |
| :--- | :--- |
| `--out <file>` | Custom output file destination (both `.json` and `.md` will be created). |
| `--anonymize` | Anonymize route paths and parameter names into structural identifiers (`segN`, `fieldN`). |
| `--finding <id>` | Include sanitized request/response excerpt for a specific finding (opt-in only). |
| `--session <file>` | Path to recorded session JSON file containing the finding to excerpt. |
| `-y, --yes` | Confirm bundle generation without interactive confirmation prompt. |

> **Privacy & Redaction Guarantee**:
> - Never includes source code, file contents, or ASTs.
> - Strictly redacts authorization headers, cookies, API tokens, passwords, and secrets.
> - Cleans local user home paths (`/Users/...`, `/home/...`).
> - Executes **zero network requests** and transmits **zero telemetry**.

---

## Continuous Integration (CI / CD) Recipes

### GitHub Actions Workflow

```yaml
name: Mantis API Contract Guard

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  contract-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: pnpm/action-setup@v4
        with:
          version: 11.24.0

      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: 'pnpm'

      - name: Install dependencies
        run: pnpm install --frozen-lockfile

      - name: Start backend server
        run: |
          pnpm start &
          npx wait-on http://127.0.0.1:3000/health

      - name: Run Mantis Contract Tests
        run: |
          pnpm mantis test . \
            --base-url http://127.0.0.1:3000 \
            --min-confidence high \
            --fail-on error \
            --html --out mantis-report.html \
            --json --out mantis-report.json

      - name: Upload Test Report
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: mantis-report
          path: |
            mantis-report.html
            mantis-report.json
```
