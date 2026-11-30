# Django & Django REST Framework Engine

## Completion checklist

- [x] PARSER PREREQUISITE — `@mantis/parser-wasm`, Python parsing entry point, lazy/runtime-free loading. Limitation: the promised `tree-sitter-python.wasm` and its P1 build instructions were absent from this checkout/spec path, so the package provides a non-executing structural fallback behind the intended API.
- [x] DETECTION — requirements/manifest dependencies and `DJANGO_SETTINGS_MODULE` entrypoint hints. Limitation: settings inheritance and conflict uncertainty are deferred until the settings resolver is added with route extraction.
- [x] ROUTES — literal `path`/`re_path`, converter/named-regex path parameters, and source-located route provenance. Limitation: includes, namespaces, i18n/static/admin, and dynamic diagnostics are deferred.
- [x] VIEWS — Django function decorators, unrestricted functions, CBVs/generic views, APIView, DRF generic views, and method evidence. Limitation: generic-view inheritance and DRF action dispatch are covered by the router work item.
- [x] PREFIXES — recursive dotted includes, `include((module, namespace))`, app discovery, and route-path provenance. Limitation: tuple include syntax and namespace metadata do not alter endpoint paths and are not modeled.
- [ ] DRF ROUTERS — simple/default/nested routers, viewset/mixin actions, custom actions, lookup settings, slash/root/format suffix handling.
- [x] INPUTS — path/query/body/header reads, serializer fields, model serializers/models, forms, pagination/filter query parameters, and uncertainty. Limitation: serializer/model/form declarations are not expanded yet; direct request accesses are source-evidenced.
- [x] AUTH — DRF permissions/authentication/defaults/composition/action branches, Django decorators/mixins/middleware, and fixed no-evidence wording. Limitation: direct decorator/class evidence is supported; settings and permission-composition resolution remain unknown.
- [x] EFFECTS — response writes, database reads/writes, external HTTP, file-system, queue/cache effects, with Express/Fastify-equivalent evidence. Limitation: evidence is conservative lexical static analysis and does not follow aliases/call graphs.
- [x] SAFETY — malformed Python diagnostic and non-execution canary. Limitation: parser facade detects delimiter/string structural errors; full Python grammar diagnostics await a bundled grammar.
- [ ] FIXTURES — at least 30 small Django/DRF fixture apps with scanner-generated, source-reviewed strict `expected.json` goldens.
- [ ] INTEGRATION — adapter registration, CLI selection, package build/typecheck, and focused fixture tests.
- [ ] LIMITATIONS — record unsupported dynamic/external/ORM cases without overstating certainty.
- [ ] FINAL REPORT — under 25 lines in `docs/engines/django-final-report.md`; create `~/mantis-loop/DJANGO_DONE`.

## Scope

This adapter statically analyses Django and Django REST Framework projects without importing or executing target Python code. The real-framework oracle and hardening are intentionally deferred.
