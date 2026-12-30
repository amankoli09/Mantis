![Mantis — API discovery and safe contract testing](assets/mantis-banner.svg)

# Mantis

See the [universal backend goal](docs/UNIVERSAL_BACKEND_GOAL.md) for the plan
to support API testing across languages and frameworks.

[![npm version](https://img.shields.io/npm/v/@mantis-dev/mantis.svg)](https://www.npmjs.com/package/@mantis-dev/mantis)
[![npm downloads](https://img.shields.io/npm/dw/@mantis-dev/mantis.svg)](https://www.npmjs.com/package/@mantis-dev/mantis)

[![Node.js >=20](https://img.shields.io/badge/Node.js-%3E%3D20-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)

Mantis is an evidence-backed static API model extractor and safety-first runtime contract test engine for Node.js + Express backend codebases. It reconstructs a comprehensive, deterministic API model directly from your source code AST without executing application code, plans safe boundary and type mutation tests, and tests your running service—linking every runtime crash, stack trace leak, or broken authorization check back to the exact source file and line.

---

## Quick start

From your backend project folder, open the interactive UI with
`npx @mantis-dev/mantis@alpha ui`.

After a local install, `npx mantis` also opens the UI in an interactive
terminal. For a backend in a subfolder, use `npx mantis ui ./backend`.
Press Enter to explore routes or `t` on the home screen to run local tests.
Mantis attempts to start a detected server when testing begins. If it cannot
start the API, start it in another terminal and use `u` on the connection
screen to enter the local URL. See the CLI README for custom server commands.

Requires Node.js 20 or newer. Install in your backend project.

```bash
npm install --save-dev @mantis-dev/mantis@alpha
npx --no-install mantis init
npx --no-install mantis scan .
npx --no-install mantis test . --dry-run --base-url http://127.0.0.1:3000
```

## Use an OpenAPI document with any backend

For a backend with an OpenAPI 3 document, run

```bash
mantis scan --spec ./openapi.yaml
mantis test --spec ./openapi.yaml --base-url http://127.0.0.1:4000 --dry-run
mantis ui --spec ./openapi.yaml --base-url http://127.0.0.1:4000
```

See [OpenAPI usage](docs/standalone-openapi.md) for live tests, credentials and
limitations. See [adapter development](docs/adapter-development.md) for source
framework selection, including ASP.NET Core, Laravel and Rails.

Mantis discovers routes by reading source files. To plan tests against a local development service, initialize a configuration and preview the plan.

```bash
npx --no-install mantis ui .
```

Review the plan before running live tests. Even a GET endpoint can have side effects. See [the safety guide](docs/safety.md).

**Already using `@amankoli09/mantis`?** That package remains available. The new organization scope is a separate package. Update your dependency when ready.

---

## 🛠 Contributing / Developing Mantis

If you are working on the Mantis source code:

```bash
git clone https://github.com/amankoli09/Mantis.git
cd Mantis
pnpm install

# Scan the built-in simple fixture
pnpm mantis scan ./fixtures/simple

# Dry-run the test plan against the simple fixture
pnpm mantis test ./fixtures/simple --dry-run --base-url http://127.0.0.1:3000

# Run all tests
pnpm test
```

---

## 🎯 What Mantis Can Do

- **AST-Only Route Extraction**: Discovers Express routes without running application code (`app.get/post/put/delete/patch/all`, `express.Router()`, nested subrouters, route factories, route chaining, ESM and CommonJS, TypeScript and JavaScript).
- **Comprehensive TypeScript Support**: Extracts typed request interfaces and handler generics (`router.get<Params, Res, Req, Query>`), class-based controllers, app factory functions, and validation schemas (Zod, Joi, express-validator).
- **TypeScript Module & Barrel Resolution**: Resolves `tsconfig.json` path mapping aliases (`paths`), ESM `.js` import specifiers mapped to `.ts` siblings, and wildcard / named barrel re-exports (`export * from`).
- **Line-Level Provenance**: Every route, parameter, and rule records where it came from (file, line number) and how it was determined (`literal`, `resolved`, `declared`, `inferred`, `unresolved`).
- **Conservative Effect Inference**: Analyzes handler AST bodies for database (Prisma, Mongoose, Sequelize, Knex, pg) and filesystem (`fs`) mutations, enforcing the Monotonic Risk Rule (`read` < `write` < `destructive`).
- **Parameter & Schema Extraction**: Extracts path, query, header, and body parameters, mapping Zod, Joi, and express-validator schemas and constraints (`email`, `uuid`, `min`, `max`, `enum`) into boundary test cases.
- **Host Guard & Safety by Default**: In safe mode, validates all DNS answers at connection time and connects only to loopback addresses; also provides SSRF protection, secret redaction (`[REDACTED]`), and proxy bypass.
- **Pure Response Oracles**: Detects unhandled 5xx crashes on invalid inputs (`no-5xx-on-bad-input`), stack trace leaks (`no-stack-trace-leak`), sensitive field exposure (`no-sensitive-fields`), and broken authentication (`auth-enforced`).
- **Cross-Analysis**: Flags routes in code that 404 at runtime (`route-in-code-404-live`), undocumented live routes (`live-route-not-in-code`), and status code or error shape inconsistencies across endpoints.
- **Baselines & Suppressions**: Adopt Mantis on legacy projects in one command (`mantis baseline create`). Suppress existing findings deterministically via line-independent fingerprints (`.mantis/baseline.json`), fail CI only on new regressions, and prune stale entries when fixed (`mantis baseline prune`).
- **Auth & Exposure Audit**: Review pre-release endpoint exposure statically with zero network requests (`mantis audit`). Detects middleware ordering pitfalls (routes before auth, unprotected sibling routers), highlights mutating endpoints with no auth evidence found, and gates CI via `--fail-on review-first`.
- **Export to Postman, .http & OpenAPI**: Export scanned API maps instantly without lock-in (`mantis export --format postman|http|openapi`). Preserves prefix grouping, path variables (`:id`), and parameter schemas while flagging uncertain endpoints.
- **Regression Pins**: Freeze findings into permanent, replayable regression tests in Git (`mantis pin <finding-id>`). In CI, `mantis test --pins` replays pins to ensure fixed bugs never silently regress.
- **Replayable Reports & Diffing**: Replay recorded sessions offline with pure oracles (`mantis report`), compare models or reports over time (`mantis diff`), and generate standalone HTML reports (`--html`).

---

## 🚧 What Mantis Can't Do Yet (Known Limitations)

To preserve trust, Mantis clearly defines its current architectural boundaries (detailed in [docs/diagnostics.md](docs/diagnostics.md) and [docs/exit-check.md](docs/exit-check.md)):

- **Dynamic Route Array Loops**: Applications that mount routes by iterating runtime arrays (e.g. `routes.forEach(r => router.use(r.path, r.route))`) cannot resolve subrouter prefixes statically without executing JavaScript. Such routes are extracted with root paths and tagged `confidence: "uncertain"` (`MT-R002` / `MT-R004`).
- **Destructured Loader Parameters**: Loader functions taking destructured Express app instances (`({ app }: { app: Application }) => ...`) do not statically bind without object binding tracking.
- **Runtime Helper Path Constants**: Route paths returned by unexecuted runtime helper functions (e.g. `ep(USERS, '/all', 'GET')`) are extracted with `<EXPRESSION>` and marked `uncertain` (`MT-R003`) to maintain zero target code execution.
- **Complex Mapped & Conditional Types**: Types requiring full compiler type-checker evaluation without AST literals emit `MT-T002` and fall back to conservative inference.
- **Supported frameworks**: static adapters are available for Express, Fastify, Hono, Koa, NestJS, Next.js, FastAPI, and Flask. Spring Boot, Go, and Django/DRF adapters are not implemented yet.
- **Arbitrary Relational Database Fixtures**: Mantis generates baseline and boundary payloads from AST inspection and schemas, but does not inspect live database tables or synthesize relational foreign keys.
- **Unattended Destructive Operations**: `DELETE` and destructive mutation tests are disabled by default and require explicit configuration plus `--allow-destructive` / `--yes` CLI authorization.

---

## 📊 Real-World Open-Source Express Benchmarks

Mantis was evaluated against open-source Express repositories with hand-curated ground truth endpoints. These are development benchmarks: findings from the repositories informed fixes, so the results are not independent held-out accuracy estimates.

### Phase 2: TypeScript Express Benchmarks (M4-07)

| Repository                                                                                       | Style                                                   |                                            Commit                                             | License |  Truth |  Found | Precision |    Recall | Uncertain | Diagnostics |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------- | :-------------------------------------------------------------------------------------------: | :-----: | -----: | -----: | --------: | --------: | --------: | ----------: |
| [realworld](https://github.com/gothinkster/node-express-realworld-example-app.git)               | TypeScript, barrel exports, subrouter root mount        | [`30b68e1`](https://github.com/gothinkster/node-express-realworld-example-app/commit/30b68e1) |   MIT   |     20 |     20 |    100.0% |    100.0% |         0 |           1 |
| [bulletproof-nodejs](https://github.com/santiq/bulletproof-nodejs.git)                           | Barrels, loaders, dependency injection, modular routing |           [`7ce1b46`](https://github.com/santiq/bulletproof-nodejs/commit/7ce1b46)            |   MIT   |      5 |      4 |    100.0% |     80.0% |         0 |           8 |
| [geekyants-express-ts](https://github.com/GeekyAnts/express-typescript.git)                      | Class controllers, app provider factory                 |          [`6b9bb70`](https://github.com/GeekyAnts/express-typescript/commit/6b9bb70)          |   MIT   |     14 |     15 |    100.0% |    100.0% |        15 |          18 |
| [watscho-express-ts](https://github.com/watscho/express-mongodb-rest-api-boilerplate.git)        | Async handlers, Joi validation schemas, subrouters      |  [`889fd16`](https://github.com/watscho/express-mongodb-rest-api-boilerplate/commit/889fd16)  |   MIT   |     14 |     14 |    100.0% |    100.0% |        14 |          17 |
| [express-generator-typescript](https://github.com/seanpmaxwell/express-generator-typescript.git) | Monorepo sample package, paths, router mounting         |   [`50628d1`](https://github.com/seanpmaxwell/express-generator-typescript/commit/50628d1)    |   MIT   |      6 |      6 |     33.3% |     33.3% |         4 |           3 |
| **Total / Overall**                                                                              | **5 TypeScript Repositories**                           |                                               —                                               |    —    | **59** | **59** | **91.5%** | **91.5%** |    **33** |      **47** |

_These results describe this benchmark set and should not be treated as an independent accuracy estimate._

Reproduce TypeScript benchmarks locally with:

```bash
pnpm benchmark:ts
```

### Phase 1: JavaScript Express Benchmarks (M1-03)

| Repository                                                                                         | Style                                     |                                            Commit                                             | License |  Truth |  Found | Precision |    Recall | Uncertain | Diagnostics |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------- | :-------------------------------------------------------------------------------------------: | :-----: | -----: | -----: | --------: | --------: | --------: | ----------: |
| [node-todo](https://github.com/scotch-io/node-todo)                                                | Small API (Route Factory)                 |              [`0fdb905`](https://github.com/scotch-io/node-todo/commit/0fdb905)               |   MIT   |      4 |      4 |    100.0% |    100.0% |         0 |           0 |
| [express-mongoose-es6-rest-api](https://github.com/kunalkapadia/express-mongoose-es6-rest-api)     | ES6 / Babel REST API with subrouters      |   [`247fedd`](https://github.com/kunalkapadia/express-mongoose-es6-rest-api/commit/247fedd)   |   MIT   |      8 |      8 |    100.0% |    100.0% |         0 |          10 |
| [express-rest-es2017-boilerplate](https://github.com/danielfsousa/express-rest-es2017-boilerplate) | Modern ES2017 / ESM, MVC with controllers |  [`b8bed6d`](https://github.com/danielfsousa/express-rest-es2017-boilerplate/commit/b8bed6d)  |   MIT   |     15 |     15 |    100.0% |    100.0% |         0 |          14 |
| [node-express-boilerplate](https://github.com/hagopj13/node-express-boilerplate)                   | MVC with routes array loop, Joi           |       [`179ae84`](https://github.com/hagopj13/node-express-boilerplate/commit/179ae84)        |   MIT   |     14 |     15 |      0.0% |      0.0% |        14 |          21 |
| [realworld](https://github.com/gothinkster/node-express-realworld-example-app)                     | TypeScript, barrel exports, subrouters    | [`30b68e1`](https://github.com/gothinkster/node-express-realworld-example-app/commit/30b68e1) |   MIT   |     20 |     20 |    100.0% |    100.0% |         0 |           1 |
| **Total / Overall**                                                                                | **5 Repositories**                        |                                               —                                               |    —    | **61** | **62** | **75.8%** | **77.0%** |    **14** |      **46** |

Reproduce Phase 1 benchmarks locally with `pnpm benchmark`. See [docs/benchmarks-ts.md](docs/benchmarks-ts.md), [docs/exit-check.md](docs/exit-check.md), and [docs/false-positive-review.md](docs/false-positive-review.md) for detailed evaluation logs.

---

## 🛡️ Safety Summary

Automated testing tools must never damage systems, leak secrets, or contact unauthorized networks. Mantis enforces safety invariants by design:

1. **Safe Mode Default**: Only endpoints with mutation effect `read` run by default. Mutations (`write`, `destructive`) require explicit config and CLI authorization.
2. **Host Guard**: Safe-mode connections are limited to local loopback addresses. DNS answers are validated at connection time. Non-HTTP protocols, bind-all addresses (`0.0.0.0`), and embedded credentials are rejected.
3. **AST-Only Discovery**: Source code is parsed statically with Babel; application code is **never** imported, evaluated, or executed at scan time.
4. **Secret Redaction**: Configured tokens, authorization headers, and leaked credentials in URLs, bodies, and error logs are replaced with `[REDACTED]` prior to display or disk serialization.
5. **Hostile Server Defense**: Streaming responses are bounded by `maxResponseBytes`, timeouts are enforced by `AbortSignal`, and cross-host redirects are refused.

Read the full threat model and test verification in [docs/safety.md](docs/safety.md).

---

## 📖 Documentation

- 💻 **[CLI Reference](docs/cli.md)**: Command flags, options, exit codes (`0`, `1`, `2`), and CI recipes.
- 📊 **[TypeScript Benchmarks](docs/benchmarks-ts.md)**: Full evaluation report on 5 real-world TypeScript Express codebases.
- ⚙️ **[Configuration Reference](docs/config.md)**: Complete schema guide for `mantis.config.json` (`allowedEffects`, `limits`, `pathParamSamples`, `probePaths`).
- 🔍 **[Finding Rules Reference](docs/findings.md)**: Catalog of every finding rule ID with payloads, evidence requirements, and confidence rationales.
- ⚠️ **[Diagnostic Codes Reference](docs/diagnostics.md)**: `MT-` diagnostic codes, troubleshooting guide, and known limitations.
- 📐 **[API Model Specification](docs/api-model.md)**: Data schema specification (`v1.2.0`) and the **1.x Stability Promise**.
- 🛡️ **[Safety Architecture](docs/safety.md)**: Comprehensive threat model and attack verification matrix.
- 📋 **[Baselines & Suppressions](docs/baseline.md)**: 5-step legacy adoption workflow, deterministic fingerprinting, and suppression rules.
- 🔍 **[Auth & Exposure Audit](docs/audit.md)**: Route protection review lists, middleware ordering pitfalls, intended-public configuration, and CI gating.
- 📦 **[Exporting API Maps](docs/export.md)**: Export scanned APIs to Postman Collection v2.1, .http, and OpenAPI 3.0 without vendor lock-in.
- 📐 **[OpenAPI Spec Verification](docs/check-spec.md)**: Compare OpenAPI 3.x specifications against Express codebase AST without sending network traffic.
- 🏛️ **[Architecture Decisions (ADRs)](docs/decisions/README.md)**: Record of architectural design decisions (ADR 0001 through 0010).
- 🚀 **[Packaging & Releasing](docs/releasing.md)**: Monorepo bundling architecture, smoke testing, and owner's manual publishing checklist.
- 📜 **[Changelog](CHANGELOG.md)**: Release history and version updates.

---

## 📦 Monorepo Packages

| Package                   | Path                       | Purpose                                                                                |
| :------------------------ | :------------------------- | :------------------------------------------------------------------------------------- |
| `mantis`                  | `packages/cli`             | Public standalone CLI binary and orchestrator (bundles core, adapter, runner)          |
| `@mantis/core`            | `packages/core`            | API Model schemas, Zod validators, response oracles, test planners, and cross-analysis |
| `@mantis/adapter-express` | `packages/adapter-express` | Express.js static AST parser, module graph resolver, and route extractor               |
| `@mantis/runner`          | `packages/runner`          | Safety-first HTTP runner, Host Guard, and session recorder                             |

---

## 🐛 Reporting Problems & Contributing

If you encounter a bug, false positive, or unsupported Express pattern:

1. Open an issue on GitHub: **[amankoli09/Mantis/issues](https://github.com/amankoli09/Mantis/issues)**
2. Include the output of `mantis scan <path> --verbose` or the relevant `MT-` diagnostic code.
3. For false-positive findings, attach the sanitized report generated with `--json`.
