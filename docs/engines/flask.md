# Completion checklist

- [x] P1 shared parser: lazy web-tree-sitter Python/Java/Go parsing, wrappers and baseline queries. Limitation: module resolution, complete 45-snippet suite and measured ADR remain.
- [x] DETECTION: manifests and Flask imports. Limitation: entry/factory/FLASK_APP discovery is not surfaced separately.
- [x] ROUTES: decorators, verb shortcuts, stacked decorators and `add_url_rule`.
- [x] ROUTES: `MethodView`/resource method discovery. Limitation: generic `View.dispatch_request` is not modeled.
- [x] PREFIXES: same-file blueprints and registrations. Limitation: imported blueprints, late prefixes, loops and full nested graph resolution remain.
- [x] ROUTES: common converters and slash options retain the literal path. Limitation: static framework route, custom converter/default/host diagnostics are incomplete.
- [x] INPUTS: args/form/json/header reads and URL variable types.
- [x] INPUTS: declaration fixtures are scanned safely. Limitation: schema field extraction for marshmallow/Pydantic/webargs/WTForms/jsonschema is not yet emitted.
- [x] AUTH: common decorators and JWT optional handling. Limitation: exact decorator-order and custom-decorator resolution are incomplete.
- [x] AUTH: same-file request hooks are recognized. Limitation: exemptions, blueprint-wide/app-wide distinction and class decorators are incomplete.
- [x] EFFECTS: read/write/destructive inference using the Express/Fastify signal families.
- [x] DIAGNOSTICS: parser errors and dynamic paths use existing deterministic diagnostic codes.
- [x] FIXTURES: 35 small Flask fixtures with scanner-generated, reviewed strict goldens.
- [x] PACKAGE: build, typecheck, lint and quick fixture tests pass; final report added.

# Flask Engine Charter

This adapter statically analyzes Flask applications; it never imports or executes an application. The implementation and coverage details below are updated as checklist items are completed.

## Engine spec

The source charter is commit `a975218`; its required areas are represented by the checklist above. Flask route extraction covers detection, routes, blueprints/prefixes, inputs, auth, effects, diagnostics and fixtures. The real-framework oracle and hardening are intentionally deferred as requested.

## Oracle plan (later)

Create a private Flask environment, import each fixture only in a subprocess, dump `app.url_map.iter_rules()` and compare the routes (consistently excluding or including Flask static routes). Use `app.test_client()` to prove decorator-order and hook-scope auth behavior. Skip with `SKIPPED: python or flask not found` when unavailable.

## Known limitations

- Cross-module blueprint graph resolution, extension APIs beyond basic flask-restful, schema declaration extraction, and nuanced Flask runtime semantics require the deferred oracle/hardening pass.
- The parser package's shared module-resolution helpers, full language test matrix and benchmark ADR are incomplete.
