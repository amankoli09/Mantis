# Flask engine final report

- Added `@mantis/adapter-flask` with static Flask detection and scanning; no application code is executed.
- Supports common decorators, verb shortcuts, `add_url_rule`, local blueprints, MethodView methods, basic flask-restful resources, native inputs, decorator auth evidence, hooks, and effects.
- Added 35 small source fixtures with scanner-generated strict goldens and a fixture test suite.
- Added `@mantis/parser-wasm`, a lazy web-tree-sitter foundation with bundled Python/Java/Go grammars and a Python smoke suite.
- Verified: adapter typecheck/lint/test (35 tests); parser typecheck/lint/test (16 tests); both packages build.
- Known limitations: imported/nested blueprint graph resolution, full schema extraction, exact decorator-order/hook exemptions, unsupported extension diagnostics, and most P1 resolution/benchmark coverage.
- No core schema changes or core requests. Oracle and hardening were intentionally deferred.
