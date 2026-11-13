# Changelog

All notable changes to Mantis will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Fixed

- Validate all DNS answers in the socket lookup for safe-mode HTTP connections and validate preflight addresses before connecting, preventing a DNS rebind between a pre-check and connection.

## [0.2.0-alpha] - 2026-10-27

### Added

- **Native TypeScript Support (`@mantis/adapter-express`)**:
  - Full AST-based static extraction for TypeScript (`.ts`, `.tsx`, `.mts`, `.cts`) codebases without requiring `tsc` compilation or emit steps.
  - Route handler generic type extraction (`router.get<Params, ResBody, ReqBody, ReqQuery>('/path', handler)`).
  - TypeScript `interface`, `type` alias, and inline literal parsing for path parameters, query interfaces, and whole-payload request bodies.
  - Class-based controller resolution (`@Controller`, class methods, static methods, and instance methods bound to router endpoints).
  - Express application and router factory function resolution (`createApp(): express.Application`).
  - Validation schema extraction for Joi (`Joi.object({...})`) and express-validator (`check('param').isEmail()`) with JSON Schema boundary constraints.
  - TypeScript `tsconfig.json` path mapping aliases (`compilerOptions.paths` and `baseUrl`).
  - ESM `.js` import specifier rewriting mapping to `.ts` / `.tsx` sibling source files.
  - Wildcard (`export * from './users'`) and named barrel re-exports.
  - Automatic `tsconfig.json` `outDir` filtering preventing duplicate scanning of compiled artifacts.
- **Diagnostics & Type Calibration (`@mantis/core`)**:
  - `MT-T001` (Type Disagreement, `warning`): Flags disagreements between inferred handler code parameter access and declared TypeScript types.
  - `MT-T002` (Unsupported TypeScript Type, `info`): Gracefully marks complex mapped/conditional types as `unknown` without crashing or blocking builds.
  - Added `'declared'` provenance kind to `ProvenanceKindSchema` for schema definitions extracted directly from TypeScript types.
- **Benchmarking & Real-World Validation**:
  - Added real-world TypeScript benchmark suite (`pnpm benchmark:ts` / `scripts/run-ts-benchmarks.ts`) testing 5 open-source TypeScript Express repositories (`realworld`, `bulletproof-nodejs`, `geekyants-express-ts`, `watscho-express-ts`, `express-generator-typescript`).
  - Measured 91.5% recall and 91.5% precision on five development benchmark projects; these are not held-out accuracy estimates.
  - Published comprehensive analysis, miss classification, and reproduction guide in `docs/benchmarks-ts.md`.
- **Documentation & Landing Page**:
  - Added dedicated TypeScript section to documentation site and updated generated references.
  - Updated marketing landing page with TypeScript status "Available now" and direct benchmark links.

### Migration Notes

- **Model Compatibility**: All changes adhere to the 1.x Stability Promise. The addition of `provenance.kind = "declared"` and diagnostics `MT-T001` / `MT-T002` are strictly non-breaking and backwards-compatible with existing consumers and reports.
- **Configuration**: No changes required for `mantis.config.json`. Existing JavaScript projects scan identically with zero regressions.

---

## [0.1.0] - 2026-10-14

### Added

- **API Model Schema (`v1.2.0`)**: Standardized, framework-agnostic AST model capturing endpoints, HTTP methods, normalized routes, parameters, whole-payload request bodies, authentication evidence, handler mutation effects, and provenance with exact file and line numbers.
- **Express Static Analysis Adapter (`@mantis/adapter-express`)**:
  - Deterministic AST extraction using `@babel/parser` and `@babel/traverse`.
  - Direct routes (`app.get`, `app.post`, `app.put`, `app.delete`, `app.patch`, `app.all()`, etc.).
  - Router hierarchies (`express.Router()`, `app.use()`, `router.use()`, nested subrouters).
  - Multi-file module graph resolution for CommonJS (`require`) and ESM (`import`) across JavaScript and TypeScript.
  - Route chaining (`app.route()`, `router.route()`), root mounts, and exported route factories.
  - Path constant propagation, string concatenation, and dynamic placeholder normalization (`<EXPRESSION>`) with capped length and collapsed whitespace.
  - Parameter extraction from `req.params`, `req.query`, `req.headers`, and `req.body`.
  - Middleware order tracking and authentication inference (`bearer`, `apiKey`, `cookie`, `custom`).
  - AST mutation effect inference (Mongoose, Prisma, Sequelize, Knex, pg, fs, fetch/axios) adhering to the Monotonic Risk Rule (`read` < `write` < `destructive`).
  - Zod validation extraction for route handlers and `validate()` middleware with JSON Schema constraint mapping.
- **Safety-First Test Runner (`@mantis/runner`)**:
  - Safe mode by default: restricts execution strictly to `read` mutation effects.
  - Host Guard: permits local loopbacks by default, with DNS pre-checks, bind-all address rejection (`0.0.0.0`, `::`), and remote URL opt-in (`allowRemote: true`). Connection-time DNS validation was added after this release.
  - Rejection of obfuscated IP representations, non-HTTP/HTTPS protocols, and embedded credentials.
  - Direct connection dispatcher bypassing ambient `HTTP_PROXY` and `HTTPS_PROXY` environment variables.
  - Hardened limits: request timeout (`limits.timeoutMs`), response byte streaming caps (`limits.maxResponseBytes`), concurrency gating, and non-fatal network failure handling.
  - Credential redaction: automatic stripping and replacement of authorization headers, query secrets, and response body tokens with `[REDACTED]`.
  - Directory traversal prevention for report output paths (`--out`).
  - AST-only static analysis with zero runtime evaluation of target application code.
- **Test Engine & Response Oracles (`@mantis/core`)**:
  - Boundary value and type mutation input generators for schema-defined and inferred parameters.
  - Pure response oracles:
    - `no-5xx-on-bad-input`: Flags unhandled server crashes on malformed/invalid inputs.
    - `server-error-on-valid-input`: Flags 5xx crashes on baseline requests (with conservative `low` confidence).
    - `no-stack-trace-leak`: Detects framework error dumps, call stacks, and internal file paths.
    - `no-sensitive-fields`: Recursively scans JSON payloads for leaked credentials or hashes (with smart auth-route token exemptions and non-secret exclusions).
    - `auth-enforced`: Flags endpoints with verified auth requirements that permit unauthenticated access (exempting optional auth).
  - Cross-analysis oracles:
    - `route-in-code-404-live`: Flags modeled routes that return 404 at runtime.
    - `live-route-not-in-code`: Flags undocumented endpoints reachable at runtime via probe paths.
    - `consistency/status-code-deviation`: Detects outlier error codes across sibling endpoints.
    - `consistency/error-response-shape`: Flags inconsistent error payload JSON structures.
  - Deterministic confidence calibration (`low`, `medium`, `high`) and `--min-confidence` threshold filtering.
- **Unified Command-Line Interface (`@mantis/cli`)**:
  - `mantis init`: Generates atomic, starter `mantis.config.json` with safe defaults.
  - `mantis scan <path>`: Statically analyzes Express codebases with `--json`, `--openapi`, and `--verbose` options.
  - `mantis test [path]`: Executes safe runtime tests with `--dry-run`, `--allow-write`, `--allow-destructive`, `--allow-remote`, `--fail-on`, and `--min-confidence`.
  - `mantis report [session]`: Offline session replay using pure oracles with zero network traffic.
  - `mantis diff <fileA> <fileB>`: Compares ApiModels or test Reports to detect introduced/removed endpoints or findings.
  - Terminal formatters with ANSI color toggle, progress summaries, and standalone HTML reports (`--html`).
- **Empirical Validation & Benchmarks**:
  - Benchmarked against 5 open-source Express repositories (`node-todo`, `express-mongoose-es6-rest-api`, `express-rest-es2017-boilerplate`, `node-express-boilerplate`, `realworld`).
  - Documented ground truth, precision, recall, and known architectural limitations.
