# Findings and Rule Reference

> **Note**: This reference is automatically generated from `packages/core/src/schema/diagnostics.ts`, `packages/core/src/oracles/index.ts`, and `packages/core/src/analysis/cross-analysis.ts`. Do not edit by hand.

This document catalogs all static analysis diagnostics and runtime test oracle rules evaluated by Mantis.

## 1. Static Analysis Diagnostics

Diagnostics are emitted during AST code scanning when encountering non-fatal syntax, unresolvable imports, dynamic route expressions, or unmounted routers.

| Code | Title | Default Severity | Description |
| :--- | :--- | :---: | :--- |
| `MT-I001` | Unresolved Handler | `info` | Route handler expression could not be statically resolved. |
| `MT-I002` | Unresolved Middleware | `info` | Middleware expression could not be statically resolved. |
| `MT-P001` | Parse Error | `error` | Syntax or parse error encountered by Babel parser; file is safely skipped. |
| `MT-R001` | Unresolved Import | `warning` | Imported router or controller file path cannot be resolved on disk. |
| `MT-R002` | Unresolved Router Mount | `warning` | Router mount target cannot be resolved or forms a cyclic mount dependency. |
| `MT-R003` | Dynamic Path | `info` | Route path uses dynamic runtime expression (template, function, or variable). |
| `MT-R004` | Unmounted Router | `warning` | Router is declared with routes but is never mounted to the application graph. |
| `MT-R005` | Unsupported Fastify Route Declaration | `warning` | A Fastify route declaration cannot be fully represented or resolved statically. |
| `MT-T001` | Type Disagreement | `warning` | Inferred parameter access in handler code disagrees with declared TypeScript type definition. |
| `MT-T002` | Unsupported TypeScript Type | `info` | Complex TypeScript type construct cannot be statically resolved without type checking. |

## 2. Response Oracles & Findings Rules

Oracles evaluate HTTP test results against the static API Model and expected contracts, emitting code-linked findings.

| Rule ID | Category | Severity | Default Confidence | Description |
| :--- | :--- | :---: | :---: | :--- |
| `auth-enforced` | Security | `error` | `high` | Endpoint classified with required authentication accepted an unauthenticated request. |
| `consistency/error-response-shape` | Consistency | `info` | `medium` | Error response JSON keys deviate from the dominant error response shape across the API. |
| `consistency/status-code-deviation` | Consistency | `info` | `medium` | Error status code deviates from the dominant status convention across sibling routes. |
| `live-route-not-in-code` | Security | `warning` | `high` | Runtime probe path returned a live response but the route is missing from source code. |
| `no-5xx-on-bad-input` | Robustness | `error` | `high` | Server returned HTTP 5xx in response to synthesized invalid input instead of 4xx. |
| `no-sensitive-fields` | Security | `warning` | `high` | Response JSON contained sensitive credential fields (password, secret, privatekey). |
| `no-stack-trace-leak` | Security | `warning` | `high` | Response body leaked internal call stacks, source lines, or module frame paths. |
| `route-in-code-404-live` | Consistency | `warning` | `high` | Route statically confirmed in source code returned HTTP 404 at runtime. |
| `server-error-on-valid-input` | Reliability | `warning` | `low` | Server returned HTTP 5xx on a presumed-valid baseline request. |

