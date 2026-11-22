# FastAPI engine charter

**Status:** planned; not supported yet. **Language:** Python. **Tier:** not assessed; do not advertise Tier 2. **Installed framework version and oracle:** NOT VERIFIED. These decisions describe implementation targets, not current scanner behavior.

Official references: [Bigger applications](https://fastapi.tiangolo.com/tutorial/bigger-applications/) · [Dependencies](https://fastapi.tiangolo.com/tutorial/dependencies/) · [Security](https://fastapi.tiangolo.com/tutorial/security/).

## Routing and evidence catalogue

| Pattern                   | Minimal example                     | Intended decision                                                                                                                           | Proving fixture                                                |
| ------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Routes and routers        | `@router.get('/users/{id}')`        | Planned: Resolve APIRouter and include_router prefixes across static imports; dynamic registration or mount remains uncertain.              | `decorators, nested-router, add-api-route` (planned)           |
| Inputs and models         | `q: str = Query(...)`, `item: Item` | Planned: Resolve supported annotations, Pydantic fields and response_model as declared evidence; unsupported expressions remain unknown.    | `query-path-header-cookie, pydantic, response-model` (planned) |
| Dependencies and security | `Depends(verify_token)`             | Planned: Track application, router and route dependency scope; inspect actual dependency semantics before claiming authentication evidence. | `dependencies, security, scope` (planned)                      |
| Dynamic Python            | `include_router(make_router())`     | Planned: Do not execute target code or guess returned routers; emit a source-located incomplete-discovery diagnostic.                       | `dynamic-router, malformed-source` (planned)                   |

Every row and fixture above is planned. A claim becomes supported only after a pinned real-framework fixture and oracle demonstrate it. Unresolved, conditional, loop-generated and unsupported declarations must preserve uncertainty or produce a source-located diagnostic; never turn missing evidence into a negative claim.

## Authentication and scope

Use source provenance and the applicable framework-specific rows above. A name, import or registration alone is not proof of authentication. Preserve middleware and guard scope and ordering when established; otherwise report “no auth evidence found” and explain that a proxy or gateway may still protect the route. The scoping rules in this charter are requirements to prove, not observed results.

## Fixture and oracle plan

Create tracked fixtures for every catalogue row, plus negative cases, malformed syntax, dynamic constructs, repeatability and source locations. In a pinned Python environment, load only trusted fixture apps; compare `app.routes` and `app.openapi()` with the static model and use TestClient to check dependency scope.

The oracle runs only our trusted fixtures locally, never user applications. A route mutation must cause comparison failure. Until fixtures are created, their count, version, oracle result and scope evidence are **NOT VERIFIED**. No framework or oracle fixture may enter a published tarball.

## Integration and limits

Implement the adapter in its own package or documented module, with lazy selection; share generic model and runner code only. Use bounded reads and contain parser errors. Apply the shared [engine structure and local gates](./README.md); add a user-facing page only when its status can be stated accurately. Do not ship or label this engine Experimental until the stated local gates and scope-specific oracle are satisfied.
