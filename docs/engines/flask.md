# Flask Engine Charter

You are building ONE Mantis engine (a framework adapter) as an independent package, to be wired into the CLI later by a separate task. Build it COMPLETELY and DEEPLY: every requirement in the ENGINE SPEC below must be implemented. Not a basic version, not a skeleton.

READ FIRST: `docs/ENGINES.md`, `docs/decisions/` (especially 0014), `packages/core/src/adapter/index.ts` (the adapter interface), and the existing Express adapter as the reference for style, provenance kinds (literal / resolved / inferred / declared / unresolved), confidence (confirmed / uncertain with reason codes) and diagnostics.

WHAT MANTIS IS: a static analyzer. It reads source code and builds an evidence-carrying API Model (routes, prefixes, inputs, auth evidence, effects). It NEVER executes, imports or evaluates the user's code.

## HARD RULES
- Static analysis only. Unknown stays unknown: mark `uncertain` with a reason code; never guess. Every fact carries evidence (file, line, column, provenance).
- No silent misses: every dynamic, looped, conditional, computed or unresolvable pattern becomes an `uncertain` route or a source-located diagnostic.
- Deterministic output (sort everything). A file that fails to parse gives a diagnostic with file:line, never a crash. Use the shared bounded-read and input-limit helpers for every file read.
- Auth wording is fixed: "no auth evidence found" plus "A proxy or gateway may still protect it." Never "unprotected" or "public".
- Do NOT change the API Model schema, report/config/session schemas or existing diagnostic codes. Only additive diagnostic codes, listed in the charter. If the core needs a change, write it to `docs/engines/<name>-core-requests.md` (what, why, exact diff) and use a local workaround inside your package. Never put framework-specific code in the core.
- Touch only: your own package, your fixtures, `docs/engines/<name>.md`. Do not edit other engines, the CLI, the TUI or `docs/daily-tracking.md`. Do NOT wire into the CLI: expose the adapter and a detect function only.
- No new dependency without a one-paragraph justification in the charter. Never execute fixture code.

## HOW TO WORK
- WRITE CODE. Most of your time goes into extractors, not documents. Work feature by feature through the spec; after each feature add fixtures (small apps, one pattern each, with an expected API Model golden) and a quick test so you know it works, then move on.
- TESTING IS DEFERRED. Do NOT build the real-framework oracle, mutation tests, benchmarks or hardening runs now; where the spec describes an ORACLE, only write it under "Oracle plan (later)" in the charter. Keep only the quick fixture and unit tests you need to see your code work.
- Commit locally on your own branch often (`engines/<name>`). Do NOT push. Do not wait for CI. Never run npm publish.
- If something fails or crashes, read the real error and fix the root cause yourself, up to 5 different attempts; never weaken or delete a test to get green. If one sub-feature is truly stuck, record it under "Known limitations" in the charter, mark affected routes `uncertain`, and keep going.
- Do not ask me anything. Do not write a status message, summary or question until the engine is FULLY complete. Before that, every reply must be a tool call.

## DONE WHEN (and only then stop)
1. Every item in the ENGINE SPEC is implemented, or listed under Known limitations with the reason.
2. The package builds, typechecks and lints, and your fixtures and quick tests pass.
3. `docs/engines/<name>.md` exists: routing patterns supported (with the verified framework version), auth and scoping rules, fixture coverage table, known limitations, oracle plan (later).
4. Everything is committed locally.
Then send ONE final message of under 30 lines: what exists, fixture and test counts, known limitations, core requests.

---

## ENGINE SPEC

**ENGINE**: Flask. **Package**: `packages/adapter-flask`. Python parsing comes from the shared parser package (P1).

### DETECTION
`flask` in requirements.txt, pyproject.toml, Pipfile, setup.py, poetry/uv lockfiles; `from flask import Flask, Blueprint`. Entry discovery: `Flask(__name__)` instantiations, `create_app()` factories, `wsgi.py`, `app.py`, `FLASK_APP` in .flaskenv or Dockerfile (strings only, never executed). Multiple apps: report each.

### ROUTES (VERIFY against the installed Flask and Werkzeug; state versions)
- `@app.route("/x", methods=["GET","POST"])` (default methods = GET; Flask adds HEAD and OPTIONS automatically: decide how the model represents them and keep it consistent with the oracle), `@app.get|post|put|delete|patch("/x")` (Flask 2.0+), `@bp.route`, `@bp.get`, stacked `@app.route` decorators (several paths for one function), `app.add_url_rule("/x", endpoint=None, view_func=f, methods=[...])`, `bp.add_url_rule`.
- Class-based views: `class UserAPI(MethodView): def get(self, id) ... def post(self)` registered with `app.add_url_rule('/users/', view_func=UserAPI.as_view('users'))`; methods come from the defined method names; `methods = [...]` and `decorators = [login_required]` class attributes (apply them as auth evidence). `View` with `dispatch_request` and `methods`.
- Blueprints: `Blueprint("name", __name__, url_prefix="/api")`, `app.register_blueprint(bp, url_prefix="/v2")` (the registration prefix OVERRIDES? VERIFY the real combination rule and write it down), nested blueprints `parent.register_blueprint(child, url_prefix=...)` (2.0+), blueprints imported across modules and packages, blueprints registered inside the app factory, in loops or from config (static list resolves; dynamic is `uncertain`), `bp.url_prefix` assigned later, `subdomain` and `host_matching` and `static_folder` (uncertain or noted).
- Converters: `<int:id>`, `<string:name>`, `<path:p>`, `<uuid:u>`, `<float:x>`, `<any(a,b):x>`, custom converters (`app.url_map.converters['x'] = ...`: unknown type), `defaults={}`, `strict_slashes`, `redirect_to`.
- Extensions: `flask_restful` (`api.add_resource(Cls, '/path', ...)`, `Resource` classes with method names) and `flask_restx`/`flask_smorest`/`flask_openapi3`/`apiflask`: decide per extension in the charter: supported (flask-restful at minimum) or `uncertain` with a diagnostic naming the extension.
- Built-in route: `/static/<path:filename>` exists by default (tag as framework route; consistent with the oracle).

### INPUTS
`request.args.get('x')`, `request.args['x']`, `request.args.getlist`, `request.form`, `request.json`, `request.get_json()`, `request.get_json(silent=True)`, `request.data`, `request.files`, `request.headers.get/[]`, `request.cookies`, `request.view_args`, view function parameters from the URL converters (typed by the converter). Declared evidence: marshmallow (`Schema().load(request.json)`, fields, `required=True`, `load_default`), pydantic (`Model(**request.json)`, `Model.model_validate(request.get_json())`), `flask_pydantic` `@validate()` with annotated params (`body: Model`, `query: Model`), `webargs` (`@use_args(schema, location='json')`, `use_kwargs`), `flask-inputs`, `wtforms` forms (`Form(request.form)`), `jsonschema.validate(request.json, schema)` with literal schemas.
- `request` escaping into another function: `uncertain`.

### AUTH (decorator ORDER and hook SCOPE are the point; VERIFY with the oracle)
- Decorators: `@login_required` (flask-login), `@jwt_required()` / `@jwt_required(optional=True)` / `@jwt_required(refresh=True)` (flask-jwt-extended: `optional=True` does NOT enforce), `@auth.login_required` (flask-httpauth, with `role=`), `@roles_required`/`@auth_required` (flask-security), `@token_required`, `@require_auth`, custom decorators resolved to their definition when static (a decorator that reads `request.headers['Authorization']` and returns 401 is evidence).
- ORDER RULE: a decorator placed ABOVE `@app.route(...)` is NOT applied to the registered view (the route registers the undecorated function): detect this and record "decorator above route: not applied". Decorators below the route apply. Stacked order below the route matters for e.g. permissions.
- Hooks: `@app.before_request` (all requests), `@bp.before_request` (that blueprint's routes only), `@bp.before_app_request` (all requests), `@app.before_first_request` (removed in newer versions; VERIFY): a hook that aborts with 401/403 (`abort(401)`, `return jsonify(...), 401`) conditioned on missing credentials is app-wide or blueprint-wide auth evidence, with exemptions when the hook checks `request.endpoint` or `request.path` (evaluate literal checks; otherwise mark `uncertain`).
- Class-view `decorators = [...]` attribute applies to every method.
- Dynamic wiring (decorators applied in loops, `app.view_functions[...] = login_required(...)`): `uncertain`.

### FIXTURES
Minimum list; add more:
`@app.route` default methods; methods list; `@app.get/post`; stacked routes; `add_url_rule`; `MethodView`; `View.dispatch_request`; `flask_restful` `Resource`; blueprint with `url_prefix`; `register_blueprint` with a different prefix; nested blueprints 3 levels across packages; app factory; blueprint registered in a loop (static and dynamic); converters of every type; custom converter; `strict_slashes`; subdomain (`uncertain`); `request.args/form/json/headers` reads; marshmallow load; pydantic body; `flask_pydantic` validate; `webargs`; request escaping (`uncertain`); `@login_required` below route; `@login_required` ABOVE route (not applied); `jwt_required` optional True; httpauth with roles; custom `token_required`; `before_request` app-wide with 401; blueprint `before_request` scope; `before_app_request`; exemption by `request.endpoint`; class-view decorators; malformed Python; canary.

### ORACLE (DO NOT BUILD NOW, write it under "Oracle plan (later)" in the charter)
Real Flask (private venv created by the test script): import each fixture app (or call its factory) in a subprocess and dump `[(rule.rule, sorted(rule.methods), rule.endpoint) for rule in app.url_map.iter_rules()]` as JSON, and compare with Mantis (exclude `/static` consistently). Prove auth with `app.test_client()` requests (401 vs 200), including the decorator-order fixtures and the blueprint-scope fixtures. Skip with "SKIPPED: python or flask not found" when the runtime is missing.

---

## PREREQUISITE (parser) — P1 SPEC

This engine needs a non-JavaScript parser. First check whether `packages/parser-wasm` (shared web-tree-sitter layer) already exists on main or on another branch. If it exists, use it. If not, build it first, following the P1 spec below, then build the engine. Keep that parser package self-contained so it can be shared.

### TASK
Build the shared non-JavaScript parsing layer. Babel only reads JavaScript and TypeScript; Python, Java and Go need another parser. Build `packages/parser-wasm` (name may follow the repo's naming).

### DECISION (pre-approved)
web-tree-sitter with prebuilt wasm grammars for Python, Java and Go. VERIFY real package names, versions and sizes by measurement. Do NOT use native tree-sitter bindings (node-gyp on the user's machine) and do NOT use the language's own tooling (needs a runtime or spawns a process). If measurements make this unworkable, choose the best remaining pure-static option and write ADR `docs/decisions/00XX-non-js-parsers.md` with the numbers.

### BUILD
1. **A lazy loader**: nothing loads unless a Python, Java or Go project is being scanned. Importing the package must add no measurable time to `mantis --version`. The wasm files ship inside the package; no runtime downloading; copy them at build time from the grammar packages.
2. **A small, language-neutral SyntaxNode wrapper**: type, text, children, parent, named fields, and exact file:line:column (1-based lines, columns as the model uses) from the tree-sitter positions; helpers: findAll(type), descendantsOfType, childByFieldName, text slices, string-literal decoding for each language (Python: raw, f, bytes, triple-quoted; Java: text blocks; Go: raw and interpreted strings).
3. **Query helpers for the patterns the engines need**: decorators (Python), annotations (Java), call expressions with receiver and arguments (all three), assignments and imports (all three), class and function definitions.
4. **Error handling**: tree-sitter ERROR and MISSING nodes become diagnostics with file:line; parsing continues on what is valid. Per-file size and time limits (use the shared bounded-read and input-limit helpers). Handle BOM, CRLF, non-UTF-8 (diagnostic), very deep nesting (limit).
5. **Import and module resolution helpers per language**: Python (relative and absolute imports, packages with `__init__.py`, `from x import y as z`, `import a.b.c`, src layouts), Java (package declaration + import to file path, same-package visibility, wildcard imports, nested classes), Go (`go.mod` module path, package directories, import aliases). Never execute anything.
6. **Cross-platform**: Windows path separators and long paths; tests that run on macOS and Linux and pass on CRLF fixtures.
7. **Tests**: for each language, at least 15 source snippets including broken, truncated, binary and giant files; determinism; positions verified against hand-counted lines and columns; memory and time measured on a 5,000-line file per language and recorded in the ADR.
8. **Record in the ADR**: install size and wasm size per grammar, parse time and memory on the 5,000-line files, and the effect on tarball size for each way of packaging (all in one package, or one optional package per language). Recommend the packaging; implement the recommended one but keep the parser API identical either way.

Follow the shared rules. Definition of done: items 1, 3 (the relevant tests), 6 and 7 of the shared definition, plus the ADR.
