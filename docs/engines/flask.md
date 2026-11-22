# Flask engine charter

**Status:** planned; not supported yet. **Language:** Python. **Tier:** not assessed; do not advertise Tier 2. **Installed framework version and oracle:** NOT VERIFIED. These decisions describe implementation targets, not current scanner behavior.

Official references: [Quickstart and routes](https://flask.palletsprojects.com/en/stable/quickstart/) · [Blueprints](https://flask.palletsprojects.com/en/stable/blueprints/).

## Routing and evidence catalogue

| Pattern                  | Minimal example                                 | Intended decision                                                                                                                      | Proving fixture                                       |
| ------------------------ | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Routes                   | `@app.route('/users', methods=['GET'])`         | Planned: Resolve literal methods and paths, including shorthand decorators and framework-generated methods verified by the oracle.     | `route, methods, implicit-methods` (planned)          |
| Blueprints and factories | `app.register_blueprint(bp, url_prefix='/api')` | Planned: Resolve static registrations, nested prefixes and known factory returns; unresolved factories remain uncertain.               | `blueprint, nested-blueprint, factory` (planned)      |
| Inputs                   | `request.args.get('q')`, `request.json`         | Planned: Record accessed query, form, body and headers; preserve converter syntax and avoid assuming validation not present in source. | `inputs, converters` (planned)                        |
| Hooks and decorators     | `@login_required` or `@bp.before_request`       | Planned: Prove decorator order and blueprint/app scope; unresolved wrappers are not proof of enforcement.                              | `decorator-order, app-hook, blueprint-hook` (planned) |

Every row and fixture above is planned. A claim becomes supported only after a pinned real-framework fixture and oracle demonstrate it. Unresolved, conditional, loop-generated and unsupported declarations must preserve uncertainty or produce a source-located diagnostic; never turn missing evidence into a negative claim.

## Authentication and scope

Use source provenance and the applicable framework-specific rows above. A name, import or registration alone is not proof of authentication. Preserve middleware and guard scope and ordering when established; otherwise report “no auth evidence found” and explain that a proxy or gateway may still protect the route. The scoping rules in this charter are requirements to prove, not observed results.

## Fixture and oracle plan

Create tracked fixtures for every catalogue row, plus negative cases, malformed syntax, dynamic constructs, repeatability and source locations. Compare trusted fixture `app.url_map` with the static model and use the Flask test client to prove decorator and before_request scope.

The oracle runs only our trusted fixtures locally, never user applications. A route mutation must cause comparison failure. Until fixtures are created, their count, version, oracle result and scope evidence are **NOT VERIFIED**. No framework or oracle fixture may enter a published tarball.

## Integration and limits

Implement the adapter in its own package or documented module, with lazy selection; share generic model and runner code only. Use bounded reads and contain parser errors. Apply the shared [engine structure and local gates](./README.md); add a user-facing page only when its status can be stated accurately. Do not ship or label this engine Experimental until the stated local gates and scope-specific oracle are satisfied.
