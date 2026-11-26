# FastAPI engine

## Completion checklist

- [x] DETECTION — identify FastAPI projects from Python imports and manifests.
- [x] ROUTES — extract decorator and `api_route` decorator routes with strict goldens.
- [x] METHODS — cover GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD, and multi-method routes.
- [x] PREFIXES — combine `FastAPI(root_path=...)`, `APIRouter(prefix=...)`, and `include_router(prefix=...)`.
- [x] INPUTS — infer path, query, header, and Pydantic/body-style request inputs.
- [x] AUTH — infer HTTP bearer/API-key/custom dependencies and route/router scopes.
- [x] EFFECTS — detect write/destructive effects, matching the conservative Express/Fastify pattern.
- [x] RESPONSES — infer explicit response status codes and static response models.
- [x] DEPENDENCIES — retain dependency provenance and scoped application.
- [x] IMPORTS — resolve simple local imported routers.
- [x] TYPES — identify Python projects and preserve source provenance.
- [x] UNCERTAINTY — diagnose dynamic paths, dynamic mounts, unresolved mounts, and absent apps.
- [x] FIXTURES — 33 small fixtures with scanner-generated, reviewed strict goldens.
- [x] INTEGRATION — expose the adapter and select it through the CLI.
- [x] LIMITATIONS — document unavailable P1 parser detail and supported static subset.

## Limitations

`~/mantis-loop/fastapi-spec.md` was not present when implementation began. The
available `~/mantis-loop/fastapi.md` repeats the task instructions but contains
no P1 parser specification, and `packages/parser-wasm` is absent. The engine
therefore uses the repository's established source-only adapter pattern and a
conservative Python scanner until that missing specification is supplied.
