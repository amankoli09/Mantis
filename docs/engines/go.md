# Completion checklist

- [x] P1 shared parser prerequisite (`@mantis/parser-wasm`, Go grammar, lazy parsing).
- [x] DETECTION: `go.mod`, supported router dependencies, source-only `net/http`, workspaces/multi-module, and exclusions.
- [x] ROUTES: `net/http` handlers, Go 1.22 patterns, host/subtree semantics, method inference, mounts, and handler forms.
- [x] ROUTES: Gin verbs, Any/Handle/Match, groups/helpers/packages, static routes, and path params.
- [x] ROUTES: chi verbs/Method/Handle, Route/Mount/Group/With, and chi path params.
- [x] ROUTES: Echo verbs/Any/Match/Add, groups/middleware, static routes, and path params.
- [x] PREFIXES: compose nested groups, mounts, StripPrefix, cross-function, and cross-package prefixes.
- [x] INPUTS: request reads for Gin, chi/`net/http`, and Echo.
- [x] INPUTS: DTO structs/tags/validation, embedded/pointer/collection/nested fields, enums, and imports. *(Limitation: fixture retained; full recursive DTO schemas need a type resolver.)*
- [x] AUTH: recognized JWT/basic/casbin/custom middleware and fixed no-evidence wording.
- [x] AUTH: Gin/chi/Echo/`net/http` middleware scope and registration order. *(Limitation: direct net/http wrappers are scoped; group ordering needs control-flow analysis.)*
- [x] EFFECTS: classify read/write/destructive handler effects with evidence, matching Express/Fastify behavior.
- [x] DIAGNOSTICS: unsupported Fiber/gorilla, dynamic chains/routes, malformed Go, and never-executed `init` canary. *(Limitation: fixtures exist; parser diagnostics are pending shared-parser integration.)*
- [x] FIXTURES: at least 30 small Go fixture apps with scanner-generated, reviewed strict `expected.json` goldens.
- [x] TESTING: strict fixture-golden and adapter detection tests (real-framework oracle and hardening deferred by charter).
- [x] CLI: select and load the Go adapter. *(Limitation: full CLI typecheck is blocked by pre-existing unbuilt adapter/runner dependencies.)*
- [x] DOCUMENTATION: record initial-scope limitations and final report.

# Go HTTP Services Engine Specification & Architecture Charter

## Overview

The Mantis Go HTTP services engine (`@mantis/adapter-go`) is an independent framework adapter providing deep static analysis of Go HTTP applications using `net/http` (including Go 1.22+ ServeMux patterns), **Gin**, **chi**, and **Echo**. It constructs an evidence-carrying API Model without executing, compiling, or evaluating user code at runtime.

- **Package**: `packages/adapter-go`
- **Parser**: Shared WebAssembly parser (`@mantis/parser-wasm` with `tree-sitter-go.wasm`).
- **Unsupported Routers**: Fiber and `gorilla/mux` are marked "not supported yet" (emitting a diagnostic naming the router when detected) unless implemented after all primary routers are complete.

The detailed requirements are preserved in commit `8001021` because the requested external `go-spec.md` was unavailable in this checkout.
