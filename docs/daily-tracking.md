# Mantis Core — Daily Progress & Activity Tracker

This document tracks all day-by-day work, architecture decisions, testing results, and feature additions across the Mantis project.

## 📅 2026-10-23 — M3-09: Regression Pins (`mantis pin`, `mantis test --pins`)

### 🎯 Goal

Save a concrete reproducer request as a committed test case when a finding is fixed, replaying it on subsequent runs to prevent regressions without a full fuzz session. Support deterministic pin creation (`mantis pin <finding-id>`), stable on-disk storage (`.mantis/pins/<fingerprint>.json`), sanitization of authentication tokens and request bodies, safety gating (`--allow-write`, `--allow-destructive`), pin replay states (`still-failing`, `fixed`, `regressed`, `changed`, `skipped`), and automatic cleanup (`mantis pin prune`).

### 🛠️ Work Done

- **Architecture Decision Record**:
  - Authored ADR 0011 (`docs/decisions/0011-regression-pins-format.md`) covering pin file format, deterministic byte-stable serialization, redaction of sensitive credentials, five replay outcome states, and regression exit code semantics.
  - Indexed ADR 0011 in `docs/decisions/README.md`.
- **Core Pinning Engine (`@mantis/core`)**:
  - Created pin data models and schemas in `packages/core/src/pins/types.ts`: `RegressionPin`, `PinnedRequest`, `PinExpectedBehavior`, `PinReplayState`, `PinReplayResult`, and `PinReplaySummary`.
  - Implemented `pin-creator.ts`:
    - `createPinFromFinding()`: extracts exact path, query params, headers, and body from findings.
    - Sanitizes auth tokens and request bodies to replace sensitive secrets with placeholders (`{{AUTH_TOKEN}}`, `{{SECRET_REFERENCE}}`).
    - Infers expected status code and behavior based on finding category, rule ID, and oracle response.
  - Implemented `io.ts`:
    - `serializeDeterministicPin()`: guarantees byte-stable key ordering for clean git diffs.
    - `savePin()`, `loadPin()`, `loadAllPins()`, `deletePin()`, and `pruneFixedPins()`.
  - Implemented `evaluator.ts`:
    - `evaluatePinReplay()`: executes pin request evaluation against live HTTP server or route model.
    - Detects 5 lifecycle states: `still-failing`, `fixed`, `regressed`, `changed`, and `skipped`.
    - Safety checks enforcing `--allow-write` and `--allow-destructive` flags before replaying mutating requests.
  - Implemented `formatter.ts`:
    - Terminal table and JSON outputs with color-coded status badges and summary counts.
  - Exported pins API in `packages/core/src/index.ts`.
- **CLI Commands Integration (`@mantis/cli`)**:
  - Implemented `mantis pin [findingId]` in `packages/cli/src/commands/pin.ts`:
    - Pin creation from session findings or active report (`mantis pin <finding-id>`).
    - Listing active pins with details and status (`mantis pin list`).
    - Pruning fixed pins (`mantis pin prune`).
    - Removing individual pins (`mantis pin remove <fingerprint>`).
  - Integrated `--pins` into `mantis test [path]` in `packages/cli/src/commands/test.ts`:
    - Safety gating with `--allow-write` and `--allow-destructive`.
    - Preserves and attaches query parameters during pin replay.
    - Updates pin file status to `fixed` when a reproducer passes.
    - Records pin replay summary in session output and fails CI with exit code 1 when any pin has `regressed`.
  - Registered CLI flags and command routing in `packages/cli/src/cli.ts`.
- **Tests & Quality Verification**:
  - Core unit test suite in `packages/core/tests/pins.test.ts` (13 tests): testing deterministic serialization, credential redaction, schema validation, and evaluator logic.
  - CLI integration test suite in `packages/cli/tests/pin.test.ts` (4 tests): verifies full lifecycle with ephemeral server (creation -> still-failing -> fix applied -> fixed -> regression injected -> exit code 1 -> prune -> route removed / changed).
  - Full workspace test suite: 55 test files passing (620/620 tests).
- **Documentation**:
  - Authored `docs/pins.md`.
  - Updated `docs/cli.md` (Section 10), `README.md`, `packages/cli/README.md`, and `docs/STATUS.md`.

### 🧪 Test & Command Verification Status

| Command          | Purpose                                  | Status  | Output Details                                   |
| :--------------- | :--------------------------------------- | :-----: | :----------------------------------------------- |
| `pnpm test`      | Run all test suites                      | ✅ PASS | 55 test files passed (620/620 tests)             |
| `pnpm typecheck` | TypeScript workspace check (`tsc -b`)    | ✅ PASS | 0 type errors across all packages                |
| `pnpm lint`      | ESLint check                             | ✅ PASS | 0 errors / 0 warnings                            |
| `pnpm build`     | Compile packages & frontend              | ✅ PASS | Clean bundles generated                          |
| `pnpm check:branding` | Verify clean repository branding        | ✅ PASS | Clean branding verified                          |
| `pnpm check:secrets`  | Verify zero leaked secrets in output | ✅ PASS | 0 leaked tokens across all outputs               |
| `pnpm pack:smoke`| Smoke test and tarball verification      | ✅ PASS | Whitelist, budget, and publint/attw passed       |
| `pnpm docs:check`| Verify CLI commands in documentation     | ✅ PASS | Quick start commands verified                    |

---

## 📅 2026-10-23 — M3-08: Self-Contained HTML Report (`mantis report --html`, `mantis test --html`, `mantis diff --html`)

### 🎯 Goal

Generate completely self-contained, offline single-file HTML reports from test sessions, reports, and diffs with inline CSS and strict CSP. Support light/dark themes with high-contrast accessibility (WCAG 2.1 AA/AAA), real-time client-side search and filtering across method/confidence/effect/status, inspectable endpoint provenance and redacted evidence, diff visualization, and zero network calls with zero `eval`. Enforce a file size budget (< 2 MB for 500 endpoints).

### 🛠️ Work Done

- **Core HTML Generator (`@mantis/core`)**:
  - Implemented `escapeHtml` and `safeJsonForHtml` in `packages/core/src/report/html-escape.ts` for ironclad XSS defense.
  - Implemented `generateHtmlReport()` in `packages/core/src/report/html-report.ts`:
    - Strict Content Security Policy (`default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; connect-src 'none';`).
    - Zero `eval()`, zero inline event attributes; all DOM interaction wired programmatically via `addEventListener`.
    - Light and dark themes matching the Mantis landing page aesthetic, with OS `prefers-color-scheme` detection and manual toggle button.
    - Interactive endpoints table with real-time search and filter pills (Method, Confidence, Effect, Status) with live count indicator.
    - Expandable endpoint provenance (file, line, mount chain, params) and redacted HTTP exchange (method, URL, headers, body, response status).
    - Diagnostics section (`MT-P001`, `MT-R001`, `MT-R002`, `MT-R003`, `MT-I001`).
    - Diff view for `mantis diff --html` displaying added/removed endpoints and introduced/resolved findings.
    - Embedded raw JSON in `<script id="mantis-report-data" type="application/json">`.
- **CLI Commands Integration (`@mantis/cli`)**:
  - `mantis test [path]`: passes model and filtered report to HTML generator when `--html` is provided.
  - `mantis report [session]`: outputs HTML report when `--html` is provided.
  - `mantis diff <fileA> <fileB>`: added `--html` option supporting both `ReportDiff` and `ApiModelDiff`.
- **Tests & Quality Verification**:
  - Headless browser validation using `jsdom` with all network connections blocked: verified filtering, searching, theme toggling, and XSS immunity against hostile fixtures.
  - File size budget test: verified 500-endpoint report stays under 2048 KB (generated size: ~1.5 MB).
  - WCAG 2.1 AA/AAA contrast and accessibility compliance tests.
  - Integration tests in `packages/cli/tests/diff.test.ts` and `packages/cli/tests/test.test.ts`.
- **Documentation**:
  - Authored `docs/html-report.md`.
  - Updated `docs/cli.md` (Sections 2, 3, 4), `README.md`, `packages/cli/README.md`, and `docs/STATUS.md`.

### 🧪 Test & Command Verification Status

| Command          | Purpose                                  | Status  | Output Details                                   |
| :--------------- | :--------------------------------------- | :-----: | :----------------------------------------------- |
| `pnpm test`      | Run all test suites                      | ✅ PASS | 53 test files passed (603/603 tests)             |
| `pnpm typecheck` | TypeScript workspace check (`tsc -b`)    | ✅ PASS | 0 type errors across all packages                |
| `pnpm lint`      | ESLint check                             | ✅ PASS | 0 errors / 0 warnings                            |
| `pnpm build`     | Compile packages & frontend              | ✅ PASS | Clean bundles generated                          |
| `pnpm check:branding` | Verify clean repository branding        | ✅ PASS | Clean branding verified                          |
| `pnpm check:secrets`  | Verify zero leaked secrets in output | ✅ PASS | 0 leaked tokens across all outputs               |
| `pnpm pack:smoke`| Smoke test and tarball verification      | ✅ PASS | Whitelist, budget, and publint/attw passed       |
| `pnpm docs:check`| Verify CLI commands in documentation     | ✅ PASS | Quick start commands verified                    |

---

## 📅 2026-10-23 — M3-07: OpenAPI Spec Check (`mantis check-spec`)

### 🎯 Goal

Implement static, zero-network OpenAPI specification comparison (`mantis check-spec <specFile> [path]`) identifying all discrepancies between an OpenAPI 3.x specification (JSON or YAML) and an Express codebase AST. Support path normalisation (`{id}` and `:id`), server base path matching, 6 discrepancy rules (`MT-S001` through `MT-S006`), baseline and suppression filtering (`.mantis/baseline.json`), safe path resolution, terminal, JSON, and Markdown formats, and `--fail-on <severity>` CI gating. Separate dynamic uncertain endpoints to prevent false "missing" reports.

### 🛠️ Work Done

- **Fixture & Golden File First (`fixtures/check-spec/`)**:
  - Authored Express fixture application (`fixtures/check-spec/app/app.js`) with 6 distinct routes covering all mismatch cases and an uncertain dynamic route.
  - Authored `fixtures/check-spec/openapi.yaml` (OpenAPI 3.0.3) covering all 6 discrepancy rules and base servers.
  - Authored `fixtures/check-spec/expected.findings.json` documenting expected findings for `MT-S001` through `MT-S006`.
  - Added golden verification test suite `fixtures/__tests__/check-spec-golden.test.ts` validating that all 6 rules match the golden file and that uncertain endpoints are never reported as missing.
- **Spec Parser & Comparison Engine (`@mantis/core`)**:
  - Added zero-dependency `yaml` parser and internal OpenAPI 3.x reader in `packages/core/src/spec/parser.ts`: extracts paths, operations, parameters, request body schemas, server base paths, and security requirements.
  - Implemented `canonicalizePath()` and `extractServerBasePath()` for robust path template matching (`/users/{id}` <-> `/users/:id`).
  - Implemented `checkSpecVsModel()` in `packages/core/src/spec/checker.ts`:
    - `MT-S001`: Endpoint in code but omitted from OpenAPI spec (undocumented).
    - `MT-S002`: Endpoint in spec but not implemented in code (stale or dead).
    - `MT-S003`: Method mismatch on matching path (e.g., PUT in spec vs PATCH in code).
    - `MT-S004`: Parameter required by spec is never accessed in code handler.
    - `MT-S005`: Parameter read in code handler is not listed in spec parameters or body schema.
    - `MT-S006`: Spec declares route secured, but handler has no auth evidence found.
    - Separates uncertain endpoints (`confidence: 'uncertain'`) so they are never flagged as `MT-S001` or `MT-S002`.
  - Implemented formatters: `formatSpecCheckTerminal()`, `formatSpecCheckMarkdown()`, and `formatSpecCheckJson()`.
  - Added core unit test suite `packages/core/tests/check-spec.test.ts` (18 tests).
- **CLI Command (`@mantis/cli`)**:
  - Implemented `mantis check-spec <specFile> [path]` in `packages/cli/src/commands/check-spec.ts`.
  - Registered command with flags: `--json`, `--markdown`, `--out <file>`, `--fail-on <severity>`, `--baseline <file>`, `--no-baseline`, `--server-base-path <url>`.
  - Integrated baseline filtering using `filterFindings()` and `.mantis/baseline.json`.
  - Added integration test suite `packages/cli/tests/check-spec.test.ts` (10 tests) with spies asserting 0 network calls.
- **Documentation**:
  - Authored `docs/check-spec.md` with real output example, rule catalog, baseline integration, and exit codes.
  - Updated `docs/cli.md` (Section 9), `README.md`, `packages/cli/README.md`, and `docs/STATUS.md`.

### 🧪 Test & Command Verification Status

| Command          | Purpose                                  | Status  | Output Details                                   |
| :--------------- | :--------------------------------------- | :-----: | :----------------------------------------------- |
| `pnpm test`      | Run all test suites                      | ✅ PASS | 52 test files passed (594/594 tests)             |
| `pnpm typecheck` | TypeScript workspace check (`tsc -b`)    | ✅ PASS | 0 type errors across all packages                |
| `pnpm lint`      | ESLint check                             | ✅ PASS | 0 errors / 0 warnings                            |
| `pnpm build`     | Compile packages & frontend              | ✅ PASS | Clean bundles generated                          |
| `pnpm check:branding` | Verify clean repository branding        | ✅ PASS | Clean branding verified                          |
| `pnpm check:secrets`  | Verify zero leaked secrets in output | ✅ PASS | 0 leaked tokens across all outputs               |
| `pnpm pack:smoke`| Smoke test and tarball verification      | ✅ PASS | Whitelist, budget, and publint/attw passed       |
| `pnpm docs:check`| Verify CLI commands in documentation     | ✅ PASS | Quick start commands verified                    |

---

## 📅 2026-10-23 — M3-06: Export to Postman, .http and OpenAPI (`mantis export`)

### 🎯 Goal

Implement static, zero-network API export (`mantis export --format postman|http|openapi`) writing ready-to-use collections and specifications from the scanned API map. Support Postman Collection v2.1 with folder prefixes, path variables (`:id`), and disabled placeholders; `.http` files compatible with VS Code REST Client and JetBrains HTTP Client; improved OpenAPI 3.0 specifications with path templates, parameter types, `x-mantis-confidence` and `x-mantis-source` extensions, and security evidence boundaries; visible flagging of uncertain endpoints; deterministic sorted output with zero secrets.

### 🛠️ Work Done

- **Golden Files First (`fixtures/nested-routers/`)**:
  - Authored `expected.postman_collection.json` validated against official Postman Collection v2.1 JSON Schema.
  - Authored `expected.http` with `@baseUrl`, `@authToken`, prefix section headers, source annotations, and disabled uncertain requests.
  - Authored `expected.openapi.json` validated with `@apidevtools/swagger-parser`.
  - Added test suite `fixtures/__tests__/export-golden-validation.test.ts` (7 tests) validating schema conformance, exact equality, and zero secrets.
- **Exporters (`@mantis/core`)**:
  - `exportPostman()` in `packages/core/src/export/postman.ts`: Mount prefix folders, one request per endpoint, `{{baseUrl}}` / `{{authToken}}` variables, path params as `:id` variables, inferred query and body placeholders disabled by default, source line descriptions, `[UNCERTAIN]` annotations and collection summary.
  - `exportHttp()` in `packages/core/src/export/http.ts`: Prefix section dividers, variables at the top, request lines, headers, body templates, and disabled uncertain requests with top summary.
  - `exportOpenApi()` in `packages/core/src/export/openapi.ts`: Improved path templating (`:id` and dynamic expressions to `{param}`), parameter typing, `x-mantis-confidence`, `x-mantis-source`, `deprecated: true` for uncertain endpoints, and security schemes only where positive auth evidence exists.
- **CLI Command (`@mantis/cli`)**:
  - Implemented `mantis export [path] --format <postman|http|openapi>` in `packages/cli/src/commands/export.ts`.
  - Added support for `--out <file>` with safe path traversal resolution, `--base-url <url>`, and `--title <title>`.
  - Validated 0 network requests executed during export (spies on HTTP, HTTPS, net, fetch).
  - Added integration test suite `packages/cli/tests/export.test.ts` (9 tests).
- **Documentation**:
  - Created complete guide [docs/export.md](export.md) including import walkthroughs for Postman, Thunder Client, and VS Code REST Client.
  - Updated `docs/cli.md` (Section 8), `README.md`, `packages/cli/README.md`, and `docs/STATUS.md`.

### 🧪 Test & Command Verification Status

| Command          | Purpose                                  | Status  | Output Details                                   |
| :--------------- | :--------------------------------------- | :-----: | :----------------------------------------------- |
| `pnpm test`      | Run all test suites                      | ✅ PASS | 49 test files passed (565/565 tests)             |
| `pnpm typecheck` | TypeScript workspace check (`tsc -b`)    | ✅ PASS | 0 type errors across all packages                |
| `pnpm lint`      | ESLint check                             | ✅ PASS | 0 errors / 0 warnings                            |
| `pnpm build`     | Compile packages & frontend              | ✅ PASS | Clean bundles generated                          |
| `pnpm docs:check`| Verify CLI commands in documentation     | ✅ PASS | Quick start commands verified                    |

---

## 📅 2026-10-23 — M3-05: Auth and Exposure Report (`mantis audit`)

### 🎯 Goal

Implement static, zero-network security audit (`mantis audit`) categorizing API endpoints into review lists: endpoints with positive auth evidence, endpoints with no auth evidence found, "review first" mutating endpoints, and intended-public endpoints configured with reasons. Detect middleware ordering pitfalls (routes before auth, unprotected sibling routers), enforce strict "no evidence found" wording, and provide terminal, JSON, and Markdown formats with `--fail-on review-first` CI gating.

### 🛠️ Work Done

- **Audit Core Engine (`@mantis/core`)**:
  - Implemented `analyzeAuthAudit(model, config)` in `packages/core/src/audit/analyzer.ts`.
  - Classifies endpoints into 4 groups: `reviewFirst` (mutating endpoints with no auth evidence), `intendedPublic` (configured in `mantis.config.json` with documented reason), `noAuthEvidence` (read-only endpoints with no auth evidence), and `withAuthEvidence`.
  - Detects ordering pitfalls: `before-middleware` (route declared before `app.use(auth)`) and `sibling-router-without-auth` (sibling router mounted without auth middleware).
  - Enforced strict language invariants: no output ever says an endpoint "has no auth" or is "unprotected"; every line states "no evidence found".
- **Formatters (`@mantis/core`)**:
  - Implemented `formatAuditTerminal`, `formatAuditMarkdown`, and `formatAuditJson` in `packages/core/src/audit/formatters.ts`.
- **CLI Command (`@mantis/cli`)**:
  - Implemented `mantis audit [path]` in `packages/cli/src/commands/audit.ts`.
  - Added support for `--config <file>`, `--json`, `--markdown`, `--out <file>`, and `--fail-on review-first` (exits 1 if review-first list is non-empty).
  - Confirmed 0 network calls executed during audit (asserted by HTTP/net/fetch spies).
- **Fixtures & Tests**:
  - Created `fixtures/auth-audit` covering all 4 exposure cases (protected, before-middleware, sibling-router, no evidence) and expected audit golden file `expected.audit.json` written before the code.
  - Added unit test suite `packages/core/tests/audit.test.ts` (4 tests).
  - Added CLI integration test suite `packages/cli/tests/audit.test.ts` (7 tests).
- **Documentation**:
  - Created `docs/audit.md` complete guide.
  - Updated `docs/cli.md`, `README.md`, `packages/cli/README.md`, `docs/STATUS.md`.

### 🧪 Test & Command Verification Status

| Command          | Purpose                                  | Status  | Output Details                                   |
| :--------------- | :--------------------------------------- | :-----: | :----------------------------------------------- |
| `pnpm test`      | Run all test suites                      | ✅ PASS | 45 test files passed (544/544 tests)             |
| `pnpm typecheck` | TypeScript workspace check (`tsc -b`)    | ✅ PASS | 0 type errors across all packages                |
| `pnpm lint`      | ESLint check                             | ✅ PASS | 0 errors / 0 warnings                            |
| `pnpm build`     | Compile packages & frontend              | ✅ PASS | Clean bundles generated                          |
| `pnpm docs:check`| Verify CLI commands in documentation     | ✅ PASS | Quick start commands verified                    |

---

## 📅 2026-10-23 — M3-04: Baselines and Suppressions

### 🎯 Goal

Implement stable, line-drift-independent finding fingerprints (`ruleId::endpointId::evidenceHash`), deterministic `.mantis/baseline.json` storage, CLI commands (`mantis baseline create`, `mantis baseline prune`), `--baseline` / `--no-baseline` filtering in `test` and `scan`, suppression and public endpoint configuration validation, ADR 0010, and comprehensive 5-step adoption documentation.

### 🛠️ Work Done

- **Fingerprint Engine (`@mantis/core`)**:
  - Implemented `computeFindingFingerprint` (`ruleId::endpointId::evidenceHash`) and `computeDiagnosticFingerprint` (`code::file::locationHash`).
  - Evidence hashing normalizes CRLF/LF line endings, machine-specific root directories, and stack trace line/column numbers (`:line:col`).
  - Finding fingerprints remain completely invariant to line number drift from insertions or deletions in surrounding code.
- **Deterministic Baseline Schema & Serialization (`@mantis/core`)**:
  - Added `BaselineSchema` with `version: 1`, `createdAt`, `updatedAt`, `findings`, and `diagnostics`.
  - Implemented `serializeDeterministicBaseline()` using recursive key sorting and canonical fingerprint/code sorting for byte-identical reproducibility.
- **Suppression & Public Endpoint Config Schemas (`@mantis/core`, `@mantis/runner`)**:
  - Added `SuppressionSchema` requiring `reason` (`min(1)`), supporting `ruleId`, `endpointId`, `fingerprint`, and ISO 8601 `expires`.
  - Added `PublicEndpointSchema` (`endpointId`, optional `reason`) for intentional unauthenticated route exposure tracking.
  - Implemented loud configuration failures when suppression reasons are omitted or suppressions have expired (`checkExpiredSuppressions`).
- **Baseline Filtering & Stale Detection (`@mantis/core`)**:
  - Implemented `filterFindings()` and `filterDiagnostics()` to separate active findings from baselined/suppressed ones.
  - Detects stale baseline entries when previously baselined fingerprints no longer match any active findings.
- **CLI Subcommands & Options (`@mantis/cli`)**:
  - Implemented `mantis baseline create [path]` and `mantis baseline prune [path]`.
  - Added `--baseline <file>` and `--no-baseline` options to `mantis test` and `mantis scan`.
  - Added stale baseline warnings to test summary and updated exit code semantics so baselined findings allow clean CI exits.
- **Documentation & Architecture Decisions**:
  - Authored [ADR 0010](decisions/0010-baseline-fingerprint-and-suppression-design.md) detailing fingerprint structure, drift tolerance, and suppression lifecycles.
  - Authored [docs/baseline.md](baseline.md) outlining the 5-step adoption flow and CLI commands.

### 🧪 Test & Command Verification Status

| Command          | Purpose                                  | Status  | Output Details                                   |
| :--------------- | :--------------------------------------- | :-----: | :----------------------------------------------- |
| `pnpm test`      | Run all test suites                      | ✅ PASS | 43 test files passed (533/533 tests)             |
| `pnpm typecheck` | TypeScript workspace check (`tsc -b`)    | ✅ PASS | 0 type errors across all packages                |
| `pnpm lint`      | ESLint check                             | ✅ PASS | 0 errors / 0 warnings                            |
| `pnpm build`     | Compile packages & frontend              | ✅ PASS | Clean bundles generated                          |
| `pnpm docs:check`| Verify CLI commands in documentation     | ✅ PASS | Quick start commands verified                    |

---

## 📅 2026-10-01 — Step 4: Express Detection & Deterministic File Walking

### 🎯 Goal

Implement Express framework detection (primary `package.json` evidence + secondary source import search) and deterministic, symlink-safe project file walking in `@mantis/adapter-express`.

### 🛠️ Work Done

- **Deterministic File Walker (`walkProjectFiles`)**:
  - Implemented [`packages/adapter-express/src/file-walker.ts`](packages/adapter-express/src/file-walker.ts) with unicode code-point ordering.
  - Supports ignore directories (`node_modules`, `dist`, `build`, `coverage`, `.git`).
  - Ignores symlinks to prevent directory traversal loops and root escapes.
  - Checks maximum file size (default 1MB) and records `skippedHugeFiles`.
  - Normalizes relative paths with forward slashes (`/`).
- **Express Detector (`detectExpress` & `ExpressAdapter`)**:
  - Implemented [`packages/adapter-express/src/detector.ts`](packages/adapter-express/src/detector.ts) returning rich structured `DetectionResult` (`detected`, `signal`, `file`).
  - Primary evidence: parses `package.json` (`dependencies.express` or `devDependencies.express`).
  - Secondary evidence: fast text search for `require('express')` or `import ... from 'express'`.
  - Implemented [`ExpressAdapter`](packages/adapter-express/src/adapter.ts) implementing `FrameworkAdapter`.
- **Fixtures & Tests**:
  - Added [`fixtures/not-express`](fixtures/not-express) (native Node HTTP app).
  - Added [`fixtures/no-package-json-express`](fixtures/no-package-json-express) and [`fixtures/no-package-json-not-express`](fixtures/no-package-json-not-express).
  - Added [`detector.test.ts`](packages/adapter-express/tests/detector.test.ts) (12 tests) and [`file-walker.test.ts`](packages/adapter-express/tests/file-walker.test.ts) (7 tests).
- **Documentation**:
  - Added Step 4 entry with "Why file walking must be deterministic" to [`docs/learning-log.md`](docs/learning-log.md).

### 🧪 Test & Command Verification Status

| Command          | Purpose                             | Status  | Output Details                                      |
| :--------------- | :---------------------------------- | :-----: | :-------------------------------------------------- |
| `pnpm lint`      | ESLint check                        | ✅ PASS | 0 errors / 0 warnings                               |
| `pnpm typecheck` | TypeScript project check (`tsc -b`) | ✅ PASS | 0 type errors across all packages                   |
| `pnpm test`      | Vitest test runner                  | ✅ PASS | 12 test suites passed (63/63 tests)                 |
| `pnpm build`     | tsup compile ESM + CJS + DTS        | ✅ PASS | Built all 4 packages cleanly                        |

---

## 📅 2026-10-01 — Step 3: Fixtures First (Golden Output Models)

### 🎯 Goal

Build the human-readable Express fixture applications and hand-write their expected API Model outputs (`expected.model.json`) *before* writing any parser/scanner code, verifying that all golden files conform to `validateModel()` and match real source line provenance.

### 🛠️ Work Done

- **Fixture Apps (`fixtures/`)**:
  - Created [`fixtures/simple`](fixtures/simple/app/app.js) with 6 routes (GET `/health`, GET `/users`, GET `/users/:id`, POST `/users`, PUT `/users/:id`, DELETE `/users/:id`), path params, and body reads (`req.body.email`).
  - Created [`fixtures/nested-routers`](fixtures/nested-routers/app/app.js) split across 3 files with `express.Router()`, `app.use('/api', router)`, `router.route().get().post()` chaining, and 1 dynamic path route triggering `MT-R003`.
  - Added readable `package.json` files listing Express dependencies in both fixture apps (uninstalled, readable only).
- **Hand-Written Golden Models**:
  - Created [`fixtures/simple/expected.model.json`](fixtures/simple/expected.model.json) with 6 confirmed endpoints and zero diagnostics.
  - Created [`fixtures/nested-routers/expected.model.json`](fixtures/nested-routers/expected.model.json) with 5 endpoints (4 confirmed, 1 uncertain with `MT-R003`) and 1 diagnostic.
- **Fixture Verification Test Suite**:
  - Implemented [`fixtures/__tests__/golden-model-validation.test.ts`](fixtures/__tests__/golden-model-validation.test.ts) verifying all golden files pass `validateModel()`.
  - Implemented [`fixtures/__tests__/provenance-line-check.test.ts`](fixtures/__tests__/provenance-line-check.test.ts) verifying every `provenance.line` across endpoints, params, and request bodies exists on disk, is within line bounds, non-empty, and matches code snippets.
- **Tooling & Config Updates**:
  - Added `fixtures/*/app/**` to [`eslint.config.js`](eslint.config.js) ignores.
  - Created [`vitest.config.ts`](vitest.config.ts) to filter out worktrees.
  - Documented concepts and decisions in [`docs/learning-log.md`](docs/learning-log.md).

### 🧪 Test & Command Verification Status

| Command          | Purpose                             | Status  | Output Details                                      |
| :--------------- | :---------------------------------- | :-----: | :-------------------------------------------------- |
| `pnpm lint`      | ESLint check                        | ✅ PASS | 0 errors / 0 warnings                               |
| `pnpm typecheck` | TypeScript project check (`tsc -b`) | ✅ PASS | 0 type errors across all packages                   |
| `pnpm test`      | Vitest test runner                  | ✅ PASS | 10 test suites passed (44/44 tests, 20 new fixture tests) |
| `pnpm build`     | tsup compile ESM + CJS + DTS        | ✅ PASS | Built all 4 packages cleanly                        |

---

## 📅 2026-09-30 — Step 2: Core API Model, Diagnostics & JSON Schema

### 🎯 Goal

Implement the central framework-agnostic `ApiModel` Zod schema, diagnostic registry, deterministic endpoint helpers, adapter interface, automated JSON Schema generation script, and comprehensive unit tests aligned with `docs/plan.md`.

### 🛠️ Work Done

- **Schema Design & Validation (`@mantis/core`)**:
  - Implemented [`ProvenanceSchema`](packages/core/src/schema/provenance.ts) with `kind` (`literal`, `resolved`, `inferred`, `unresolved`), `filePath`, `line`, `column`, `snippet`.
  - Implemented [`ConfidenceSchema`](packages/core/src/schema/provenance.ts) (`confirmed`, `uncertain`) with required `confidenceReason` for any uncertain endpoints.
  - Implemented [`EndpointSchema`](packages/core/src/schema/endpoint.ts) supporting methods, path, auth, effect (`read`, `write`, `destructive`, `unknown`), parameters, request body, responses, and middleware.
  - Implemented [`ApiModelSchema`](packages/core/src/schema/model.ts) (`modelVersion: "1.0.0"`, `project`, `metadata`, `endpoints`, `diagnostics`) and `validateModel()`.
- **Diagnostic Registry & Templates**:
  - Implemented [`DiagnosticSchema`](packages/core/src/schema/diagnostics.ts) with `file` and `line`, registry, and factory helper `createDiagnostic()` for `MT-P001` (parse error), `MT-R001` (unresolved import), `MT-R002` (unresolved router mount), and `MT-R003` (dynamic path).
- **Framework Adapter Interface**:
  - Defined [`FrameworkAdapter`](packages/core/src/adapter/index.ts) with `name`, `detect(projectRoot)`, and `scan(projectRoot)`.
- **Deterministic Helpers**:
  - Implemented [`generateEndpointId`](packages/core/src/helpers/endpoint-helpers.ts) (`"METHOD /path"`) and [`sortEndpoints`](packages/core/src/helpers/endpoint-helpers.ts) using locale-independent code-point string comparison (`compareStrings`).
- **Automated JSON Schema Export**:
  - Created [`packages/core/scripts/generate-schema.ts`](packages/core/scripts/generate-schema.ts) generating [`packages/core/api-model.schema.json`](packages/core/api-model.schema.json) via `pnpm run gen:schema`.
- **Documentation**:
  - Created [`docs/api-model.md`](docs/api-model.md) explaining all fields in plain language.
  - Updated [`docs/learning-log.md`](docs/learning-log.md) covering why provenance matters.

### 🧪 Test & Command Verification Status

| Command               | Purpose                             | Status  | Output Details                                   |
| :-------------------- | :---------------------------------- | :-----: | :----------------------------------------------- |
| `pnpm run gen:schema` | Generate `api-model.schema.json`    | ✅ PASS | Created valid Draft-07 JSON Schema               |
| `pnpm lint`           | ESLint check                        | ✅ PASS | 0 errors / 0 warnings                            |
| `pnpm typecheck`      | TypeScript project check (`tsc -b`) | ✅ PASS | 0 type errors across all packages                |
| `pnpm test`           | Vitest test runner                  | ✅ PASS | 8 test suites passed (24/24 tests)               |
| `pnpm build`          | `tsup` compile ESM + CJS + DTS      | ✅ PASS | Built clean bundles without test/script emission |

---

## 📅 2026-09-30 — Step 1: Repo Skeleton, Tooling & Verification Tests

### 🎯 Goal

Initialize the clean TypeScript monorepo workspace for Mantis Core with strict typechecking, linting, formatting, testing, dual-format building (ESM/CJS), CI workflow, and initial smoke tests.

### 🛠️ Work Done

- **Monorepo Structure (`pnpm`)**:
  - Created [`pnpm-workspace.yaml`](pnpm-workspace.yaml) linking `packages/*`.
  - Initialized 4 empty packages: `@mantis/core`, `@mantis/adapter-express`, `@mantis/runner`, `@mantis/cli`.
- **TypeScript Strict Setup**:
  - Created [`tsconfig.base.json`](tsconfig.base.json) and root [`tsconfig.json`](tsconfig.json).
- **Linting & Code Formatting**:
  - Configured modern ESLint Flat Config [`eslint.config.js`](eslint.config.js) and Prettier.
- **Dual Builds & Bundling**:
  - Configured `tsup` across all packages for ESM/CJS/DTS outputs.
- **Unit Testing**:
  - Configured Vitest across all packages with smoke tests.
- **Automation & CI**:
  - Configured GitHub Actions CI workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml).
- **Documentation**:
  - Created [`README.md`](README.md) and [`docs/learning-log.md`](docs/learning-log.md).

### 🧪 Test & Command Verification Status

| Command          | Purpose                             | Status  | Output Details                   |
| :--------------- | :---------------------------------- | :-----: | :------------------------------- |
| `pnpm install`   | Install workspace packages          | ✅ PASS | Synced 5 workspace projects      |
| `pnpm lint`      | ESLint check                        | ✅ PASS | 0 errors / 0 warnings            |
| `pnpm typecheck` | TypeScript project check (`tsc -b`) | ✅ PASS | No type issues                   |
| `pnpm test`      | Vitest test runner                  | ✅ PASS | 4 test suites passed (4/4 tests) |
| `pnpm build`     | tsup compile ESM + CJS + DTS        | ✅ PASS | All 4 packages generated `dist/` |

---

## 📌 Daily Log Template for Future Entries

```markdown
## 📅 YYYY-MM-DD — [Milestone / Feature Name]

### 🎯 Goal

[Brief 1-line description of the day's objective]

### 🛠️ Work Done

- [Task 1]
- [Task 2]

### 🧪 Test & Command Verification Status

| Command          | Purpose    | Status  | Output Details |
| :--------------- | :--------- | :-----: | :------------- |
| `pnpm test`      | Run tests  | ✅ PASS | [Summary]      |
| `pnpm typecheck` | Typecheck  | ✅ PASS | [Summary]      |
| `pnpm lint`      | Lint check | ✅ PASS | [Summary]      |
| `pnpm build`     | Build      | ✅ PASS | [Summary]      |
```
