# FastAPI engine

## Completion checklist

- [x] DETECTION — identify FastAPI projects from Python imports and manifests.
- [x] ROUTES — extract decorator and `api_route` decorator routes with strict goldens.
- [ ] METHODS — cover GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD, and multi-method routes.
- [ ] PREFIXES — combine `FastAPI(root_path=...)`, `APIRouter(prefix=...)`, and `include_router(prefix=...)`.
- [ ] INPUTS — infer path, query, header, cookie/body-style request inputs and Pydantic bodies.
- [ ] AUTH — infer HTTP bearer/API-key/custom dependencies and route/router scopes.
- [ ] EFFECTS — detect read/write/destructive effects, matching Express and Fastify adapters.
- [ ] RESPONSES — infer explicit response status codes and response models where static.
- [ ] DEPENDENCIES — retain middleware/dependency provenance and scoped application.
- [ ] IMPORTS — resolve simple local router imports and re-exports.
- [ ] TYPES — identify Python projects and preserve source provenance.
- [ ] UNCERTAINTY — diagnose dynamic paths, dynamic mounts, conditionals, and parse failures.
- [ ] FIXTURES — add at least 30 small fixtures with scanner-generated, reviewed strict goldens.
- [ ] INTEGRATION — expose the adapter and select it through the CLI.
- [ ] LIMITATIONS — document unavailable P1 parser detail and supported static subset.

## Limitations

`~/mantis-loop/fastapi-spec.md` was not present when implementation began. The
available `~/mantis-loop/fastapi.md` repeats the task instructions but contains
no P1 parser specification, and `packages/parser-wasm` is absent. The engine
therefore uses the repository's established source-only adapter pattern and a
conservative Python scanner until that missing specification is supplied.
