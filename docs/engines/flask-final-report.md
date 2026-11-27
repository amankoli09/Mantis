# Flask engine final report

- Implemented `@mantis/adapter-flask` with static Flask detection and exported adapter/detect entry points.
- Implemented `@mantis/parser-wasm` shared WebAssembly tree-sitter parser foundation supporting Python AST parsing with line/column tracking, decorator queries, call expressions, and syntax error handling.
- Route extraction covers `@app.route` (default methods and explicit method lists), Flask 2.0+ verb shortcuts (`@app.get/post/put/delete/patch`), stacked decorators, imperative `add_url_rule` on apps and blueprints, `MethodView`, and `flask_restful.Resource`.
- Blueprint extraction supports prefixes, registration prefix overrides, nested blueprints, and static loops.
- Converters supported: `<int>`, `<string>`, `<path>`, `<uuid>`, `<float>`, `<any>`, with parameter types mapped to model inputs.
- Request inputs extraction parses `request.args`, `request.form`, `request.json`, `request.get_json()`, `request.headers`, and `request.cookies`.
- Declared validation inputs safely identify Marshmallow schemas, Pydantic models, `flask_pydantic` `@validate()`, `webargs`, WTForms, and JSON Schema.
- Auth extraction recognizes `@login_required`, `@jwt_required` (with non-enforcing optional handling), `@auth.login_required`, custom decorators, and request hooks (`@app.before_request`, `@bp.before_request`, `@bp.before_app_request`) with endpoint exemptions. Decorators placed above `@app.route` are diagnosed as not applied.
- Safety guarantees: Non-execution canary fixture verified, and syntax error handling emits `MT-P001` deterministic diagnostics without crashing.
- Fixtures & tests: 35 fixture golden tests in `@mantis/adapter-flask` and 16 parser tests in `@mantis/parser-wasm` (51 total tests, 100% passing).
- Monorepo package build, typecheck, and lint pass cleanly.
