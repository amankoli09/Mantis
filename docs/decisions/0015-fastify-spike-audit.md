# ADR 0015: Fastify adapter boundary spike

Status: experimental research; do not merge the spike implementation.

## Scope and method

Search core, runner, CLI and TUI for Express imports, names and framework-specific semantics; inspect the adapter interface, model and consumers. A synthetic fixture exercises literal shorthand GET and POST only. This does not establish Fastify coverage or held-out accuracy.

## Boundary findings

| Location | Classification | Finding and next step |
| --- | --- | --- |
| `packages/core/src/adapter/index.ts:7` | Generic already | `FrameworkAdapter` and `selectFrameworkAdapter` provide a common interface and explicit ambiguity handling. |
| `packages/core/src/schema/model.ts:7` | Generic change needed | Framework is a string, but defaults to Express. Decide explicit framework handling without changing existing schema defaults silently. |
| `packages/core/src/schema/endpoint.ts:105`, `packages/core/src/audit/analyzer.ts:82` | Generic change needed | `mountChain` provenance and sibling auth heuristics assume router ancestry; Fastify encapsulated plugins and hooks require separate evidence semantics. Do not infer inherited authorization from this spike. |
| `packages/core/src/helpers/endpoint-helpers.ts` | Needs further review | Route IDs and path normalization must be checked for Fastify constraints, duplicate routes and plugin prefixes. |
| `packages/core/src/export/openapi.ts:50`, `packages/core/src/analysis/cross-analysis.ts:34` | Generic change needed | Colon parameter handling is Express-described and must be checked for Fastify wildcard and constraint semantics. |
| `packages/core/src/export/openapi.ts:321`, `packages/core/src/export/postman.ts:274`, `packages/core/src/bundle/builder.ts:150` | Generic change needed | Express fallback names must not mislabel other frameworks. |
| `packages/core/src/spec/checker.ts:79` | Generic change needed | Diagnostic wording names Express handlers and codebases. |
| `packages/cli/src/commands/scan.ts:4`, `test.ts:5`, `audit.ts:10`, `export.ts:9`, `bundle.ts:12`, `check-spec.ts:13`, `diff.ts:12`, `baseline.ts:3` | Express-specific selection in CLI | Commands import the Express adapter directly. Introduce shared adapter selection and preserve existing Express behavior. |
| `packages/cli/src/cli.ts:307`, `:350`, `packages/cli/src/tui/data.ts:11`, `:125`, `packages/cli/src/tui/views/home.ts:91` | Express-specific selection and wording | TUI entry, loading and stack labels are Express-specific. Inject selected adapter and derive displayed stack from model. |
| `packages/cli/src/ui/formatters.ts:11`, `packages/cli/src/cli.ts:38` | Generic change needed | Scan output and command help hard-code Express. |
| `packages/cli/src/tui/views/explorer.ts:20` | Generic already with caveats | Explorer renders shared endpoint data; path-chain semantics and unknown evidence need review for Fastify. |
| `packages/core/src/schema/endpoint.ts:19` | Generic already with caveats | Effect evidence is generic data, but the adapter must infer it conservatively; HTTP method alone cannot prove an operation read-only. |
| `packages/runner/src` | Needs further review | Runner consumes models and plans rather than importing an adapter; validate Fastify route parameters and HTTP behavior before declaring parity. |
| `packages/cli/src/commands/init.ts`, `packages/core/src/schema/runner.ts` | Needs further review | Review generated config and defaults against a real Fastify application; schema changes are not authorized in this spike. |

## Decision

**Conditional go** for a separate full Fastify design: the schema-valid fixture model is rendered by the built scan command, the interactive Explorer and HTML generator when explicitly enabled by `MANTIS_FASTIFY_SPIKE=1`. Without that flag the normal CLI rejects the fixture. Generic adapter selection and truthful framework labels are medium-sized changes; plugin/auth semantics and route extraction require separate, larger design and evidence. Express goldens must stay unchanged. ADR 0014 does not conflict: this is a separate adapter and does not execute scanned code.

This is not a release recommendation. A synthetic, fabricated session containing the extracted route was rendered through `mantis report` in an automated test; no request was sent. A pseudo-terminal test displayed `GET /health` in the interactive Explorer. Exhaustive boundary coverage is **NOT VERIFIED**. Plugin prefixes, hooks, schemas, dynamic registration, TypeScript Fastify projects, real-world accuracy and invisible dynamic routes are also **NOT VERIFIED**. The fixture-only scanner does not establish that the receiver is a Fastify instance and is intentionally not safe to ship as framework support; it must be discarded or rewritten. The experimental wiring is included in this branch's build, so never merge, publish or distribute that build.
