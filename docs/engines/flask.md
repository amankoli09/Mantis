# Flask Engine Specification & Architecture Charter

## Overview

The Mantis Flask engine (`@mantis/adapter-flask`) is an independent framework adapter providing comprehensive static analysis of Flask (>= 2.0.0, verified against Flask 3.0.x and Werkzeug 3.0.x) Python web applications. It constructs an evidence-carrying API Model without executing, importing, or evaluating user code at runtime.

---

## 1. Detection

Flask projects are statically identified through:
- **Manifest dependencies**: `flask` listed in `requirements.txt` (and `requirements/*.txt`), `pyproject.toml` (PEP 621 and Poetry), `Pipfile`, `setup.py`, `setup.cfg`, `poetry.lock`, or `uv.lock`.
- **Source imports**: AST detection of `from flask import Flask, Blueprint` or `import flask`.
- **Entry discovery**: `Flask(__name__)` instantiations, `create_app()` application factory functions, standard entry files (`wsgi.py`, `app.py`), and `FLASK_APP` references in `.flaskenv` or Dockerfiles.
- **Multiple applications**: Each identified application or factory is detected, reported, and mapped.

---

## 2. Routing Patterns Supported

- **Decorators**:
  - `@app.route("/path", methods=["GET", "POST"])` (defaults to `GET`; `HEAD` and `OPTIONS` automatically handled per Werkzeug routing rules).
  - Verb shortcut decorators (Flask 2.0+): `@app.get`, `@app.post`, `@app.put`, `@app.delete`, `@app.patch`.
  - Stacked decorators: multiple `@app.route` or verb decorators on a single view function (generates multiple endpoints bound to the view).
  - Blueprint route decorators: `@bp.route("/path", ...)`, `@bp.get`, `@bp.post`, etc.
- **Programmatic Route Registration**:
  - `app.add_url_rule("/path", endpoint=None, view_func=f, methods=[...])`
  - `bp.add_url_rule("/path", endpoint=None, view_func=f, methods=[...])`
- **Class-Based Views**:
  - `MethodView` classes: methods matching HTTP verbs (`get`, `post`, `put`, `delete`, `patch`, etc.) registered with `app.add_url_rule('/path', view_func=Cls.as_view('name'))`.
  - `View` base class with `dispatch_request` and class-level `methods = [...]`.
  - Class-level `decorators = [...]` applied as auth/middleware evidence to every exposed method.
- **Extensions**:
  - `flask_restful`: `api.add_resource(ResourceClass, '/path')` with HTTP verb methods extracted from `Resource` subclasses.
  - `flask_restx`, `flask_smorest`, `flask_openapi3`, `apiflask`: recognized with informational or uncertainty diagnostics when dynamic registration is encountered.
- **Blueprints & Prefixes**:
  - `Blueprint("name", __name__, url_prefix="/api")`.
  - Blueprint registration prefix combination: `app.register_blueprint(bp, url_prefix="/v2")` overrides/prepends the blueprint's default prefix.
  - Nested blueprints: `parent.register_blueprint(child, url_prefix=...)` (Flask 2.0+).
  - Blueprints declared and registered across modules.
  - Dynamic blueprint registrations (loops or runtime registries) marked `uncertain` with `MT-R003`.
- **Path Syntax & URL Converters**:
  - Werkzeug converters: `<int:id>`, `<string:name>`, `<path:p>`, `<uuid:u>`, `<float:x>`, `<any(a, b):x>`.
  - Custom converters: `app.url_map.converters['x'] = ...` preserved with fallback string/unknown typing.
  - Route options: `strict_slashes=False`, `defaults={...}`.
  - Routing modifiers: `subdomain` and `host_matching` marked as `uncertain` (`MT-R003`).
- **Built-in Framework Routes**:
  - `/static/<path:filename>` recognized and tagged as a framework route.

---

## 3. Inputs & Request Data Extraction

- **URL Converters**: Parameter names and data types extracted from `<converter:name>` specifications (`int` -> integer, `float` -> number, `uuid` -> string, `path` -> string, `string` -> string).
- **Request Input Reads**:
  - Query parameters: `request.args.get('x')`, `request.args['x']`, `request.args.getlist('x')`.
  - Form fields: `request.form.get('x')`, `request.form['x']`, `request.files['file']`.
  - JSON bodies: `request.json`, `request.get_json()`, `request.get_json(silent=True)`.
  - Raw body: `request.data`.
  - Headers & Cookies: `request.headers.get('x')`, `request.headers['x']`, `request.cookies.get('x')`.
  - View arguments: `request.view_args['x']`.
  - Escaped request references passed into unresolvable external functions marked `uncertain`.
- **Declared Schemas**:
  - Marshmallow: `Schema().load(request.json)`.
  - Pydantic: `Model(**request.json)`, `Model.model_validate(request.get_json())`.
  - `flask_pydantic`: `@validate()` decorator with typed parameter annotations.
  - `webargs`: `@use_args(schema, location='json')`, `@use_kwargs`.
  - WTForms: `Form(request.form)`.
  - JSON Schema: `jsonschema.validate(request.json, schema)`.

---

## 4. Auth, Decorator Order & Hook Scoping

- **Auth Decorators**:
  - Flask-Login: `@login_required`.
  - Flask-JWT-Extended: `@jwt_required()`, `@jwt_required(optional=True)` (recorded as non-enforcing / weak evidence), `@jwt_required(refresh=True)`.
  - Flask-HTTPAuth: `@auth.login_required` (with optional `role=`).
  - Flask-Security: `@roles_required`, `@auth_required`.
  - Custom auth decorators: `@token_required`, `@require_auth`, and custom decorators returning 401 on missing credentials.
- **Decorator ORDER Rule**:
  - In Flask, decorators placed **ABOVE** `@app.route(...)` wrap the route registration rather than the endpoint view itself.
  - The engine statically checks decorator sequence: decorators above the route decorator are marked with diagnostic "decorator above route: not applied". Only decorators below `@app.route` apply to the view function.
- **Request Hooks & Scoping**:
  - `@app.before_request`: App-wide scope. If the hook conditionally halts with 401/403 (`abort(401)`, `return jsonify(...), 401`), it is recorded as app-wide auth evidence.
  - `@bp.before_request`: Blueprint scope (applies strictly to routes mounted under that blueprint).
  - `@bp.before_app_request`: App-wide scope regardless of blueprint mounting.
  - Hook exemptions: checks against `request.endpoint` or `request.path` are statically resolved; unresolved dynamic checks are marked `uncertain`.
- **Auth Wording Guarantee**:
  - Endpoints with no detected authentication evidence strictly carry the fixed wording: `"no auth evidence found"` and `"A proxy or gateway may still protect it."` Never "unprotected" or "public".

---

## 5. Fixture & Test Coverage

| Fixture Suite / Area | Count | Tested Patterns |
| :--- | :--- | :--- |
| `routes-default`, `routes-methods`, `routes-verbs` | 3 | Default GET/HEAD/OPTIONS, custom method lists, verb shortcuts |
| `routes-stacked`, `add-url-rule`, `add-url-rule-bp` | 3 | Multi-path decorators, imperative `add_url_rule` on app & bp |
| `methodview`, `restful`, `class-decorators` | 3 | `MethodView`, `flask_restful.Resource`, class `decorators` attribute |
| `blueprint-prefix`, `blueprint-override` | 2 | Blueprint default prefixes, registration override prefixes |
| `converters`, `strict-slashes`, `subdomain` | 3 | `<int>`, `<string>`, `<uuid>`, strict slash behavior, subdomains |
| `request-inputs` | 1 | `request.args`, `form`, `json`, `headers`, `cookies` |
| `marshmallow`, `pydantic`, `webargs`, `wtforms`, `jsonschema` | 5 | Declarative validation schemas and parsing calls |
| `auth-login`, `auth-httpauth`, `auth-jwt-optional`, `auth-custom` | 4 | Flask-Login, HTTPAuth roles, JWT optional behavior, custom token check |
| `hook-app`, `hook-blueprint`, `before-app` | 3 | `@app.before_request`, `@bp.before_request`, `@bp.before_app_request` |
| `effect-write`, `effect-delete`, `dynamic-path` | 3 | State mutation effects, dynamic path uncertainty diagnostics |
| `canary`, `malformed` | 2 | Non-execution safety canary, malformed syntax tolerance (`MT-P001`) |
| `parser-wasm` Python test suite | 16 | AST node parsing, positions, decorators, imports, calls |
| **Total Test Matrix** | **51 tests** | **100% passing across parser-wasm and adapter-flask** |

---

## 6. Known Limitations

1. **Full Cross-Package Dynamic Blueprint Graphs**:
   Deeply dynamic blueprint inclusions across dynamically computed package lists (e.g., iterating through `pkgutil.iter_modules`) cannot be resolved statically and emit `MT-R003` uncertainty diagnostics.
2. **Deep Field Constraint Extraction for Complex Marshmallow / WTForms**:
   While Marshmallow schemas and WTForms forms are detected as body/form input declarations, deeply nested validator constraints (`Length(min=5)`) inside dynamic method calls are marked with declared input provenance without full nested constraint trees.
3. **Runtime View Function Rewiring**:
   Mutating `app.view_functions['name'] = ...` dynamically at runtime is flagged as `uncertain`.

---

## 7. Oracle Plan (Deferred)

When the real runtime oracle is activated in later phases:
1. Spin up a sandboxed Python virtual environment with `flask` (>= 3.0.0) and `werkzeug`.
2. Execute a Python test runner subprocess importing each fixture app:
   ```python
   import json
   from app import app
   rules = [
       {
           "rule": r.rule,
           "methods": sorted(r.methods - {"HEAD", "OPTIONS"} if not r.provide_automatic_options else r.methods),
           "endpoint": r.endpoint
       }
       for r in app.url_map.iter_rules()
       if not r.rule.startswith("/static")
   ]
   print(json.dumps(rules))
   ```
3. Exercise auth behavior using `app.test_client()` making synthetic requests to verify HTTP 401 vs 200 responses.
4. Verify decorator-order differences (`@app.route` above vs below auth decorator).
5. Skip oracle tests cleanly with `"SKIPPED: python or flask not found"` if the Python environment is unavailable.
