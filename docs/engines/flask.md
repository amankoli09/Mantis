# Completion checklist

- [ ] P1 shared parser: lazy web-tree-sitter Python/Java/Go parsing, wrappers, queries, resolution, diagnostics, cross-platform tests and ADR.
- [ ] DETECTION: manifests, imports, entry discovery, factories and multiple apps.
- [ ] ROUTES: decorators, verb shortcuts, stacked decorators and `add_url_rule`.
- [ ] ROUTES: class views and flask-restful resources.
- [ ] PREFIXES: blueprints, registrations, nested/imported/factory/loop wiring and late prefixes.
- [ ] ROUTES: converters, defaults, slash redirects, host/subdomain/static behavior and unsupported extensions.
- [ ] INPUTS: native request reads and typed URL variables.
- [ ] INPUTS: marshmallow, Pydantic, flask-pydantic, webargs, flask-inputs, WTForms and jsonschema.
- [ ] AUTH: decorators, decorator order, custom decorators and dynamic wiring diagnostics.
- [ ] AUTH: app/blueprint hooks, app-wide hooks, exemptions and class-view decorators.
- [ ] EFFECTS: write/destructive inference and evidence, matching Express/Fastify conventions.
- [ ] DIAGNOSTICS: malformed/dynamic/unsupported sources with deterministic, bounded scanning.
- [ ] FIXTURES: at least 30 small Flask fixtures with scanner-generated, reviewed strict goldens.
- [ ] PACKAGE: build, typecheck, lint, quick fixture tests, documentation and final report.

# Flask Engine Charter

This adapter statically analyzes Flask applications; it never imports or executes an application. The implementation and coverage details below are updated as checklist items are completed.

## Engine spec

The source charter is commit `a975218`; its required areas are represented by the checklist above. Flask route extraction covers detection, routes, blueprints/prefixes, inputs, auth, effects, diagnostics and fixtures. The real-framework oracle and hardening are intentionally deferred as requested.

## Oracle plan (later)

Create a private Flask environment, import each fixture only in a subprocess, dump `app.url_map.iter_rules()` and compare the routes (consistently excluding or including Flask static routes). Use `app.test_client()` to prove decorator-order and hook-scope auth behavior. Skip with `SKIPPED: python or flask not found` when unavailable.

## Known limitations

None recorded yet.
