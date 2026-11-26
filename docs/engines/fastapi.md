# FastAPI Engine Specification & Architecture Charter

## Overview

The Mantis FastAPI engine (`@mantis/adapter-fastapi`) is an independent framework adapter providing comprehensive static analysis of FastAPI (>= 0.100.0, verified against 0.115.x) Python web applications. It constructs an evidence-carrying API Model without executing, importing, or evaluating user code at runtime.

---

## 1. Detection

FastAPI projects are detected via:
- Manifest dependencies: `fastapi` in `requirements.txt` (and `requirements/*.txt`), `pyproject.toml` (PEP 621 and Poetry), `Pipfile`, `setup.cfg`, `setup.py`, `poetry.lock`, and `uv.lock`.
- Source imports: `from fastapi import ...` or `import fastapi`.
- Entry discovery: `FastAPI(...)` instance declarations (any variable name), `uvicorn.run("module:app")` invocation hints, Dockerfile CMDs, and Procfiles. Multiple application instances are reported and mapped.

---

## 2. Routing Patterns Supported

- **Decorators**:
  - `@app.get`, `@app.post`, `@app.put`, `@app.delete`, `@app.patch`, `@app.options`, `@app.head`
  - `@router.<method>`
  - `@app.api_route("/path", methods=[...])`
- **Programmatic Route Registration**:
  - `app.add_api_route("/path", endpoint, methods=[...])`
  - `router.add_api_route("/path", endpoint, methods=[...])`
- **Router Prefixes & Nesting**:
  - `APIRouter(prefix="/items", ...)`
  - `app.include_router(router, prefix="/api/v1", ...)`
  - Multi-level nested routers across files and packages (`router.include_router(child, prefix=...)`).
  - Relative and aliased imports (`from app.routers import items as items_router`).
- **Loop Inclusions**:
  - Static list unrolling: `for r in [r1, r2]: app.include_router(r)` statically resolves and mounts each router.
  - Dynamic loops: `for r in routers: app.include_router(r)` emits `MT-R003` diagnostic and marks routes `uncertain`.
- **Mounts**:
  - StaticFiles: `app.mount("/static", StaticFiles(...))` emitted as informational diagnostic (`MT-R005`).
  - Sub-apps: `app.mount("/sub", sub_app)` followed when `sub_app` is a resolvable FastAPI instance.
  - WSGI mounts: `app.mount("/flask", WSGIMiddleware(...))` marked as `uncertain` with framework-identifying diagnostic.
- **WebSockets**:
  - `@app.websocket("/ws")` is not an HTTP route; emitted as diagnostic `MT-R005` rather than silently dropped.
- **Path Syntax & Typing**:
  - `{item_id}` and `{file_path:path}` path converters.
  - Python typings: `Annotated[...]`, `Optional[X]`, `X | None`, `list[X]`, `typing.List`.

---

## 3. Inputs & Pydantic Schema Extraction

- **Path Parameters**: Extracted from `{param}` tokens in route paths; always `in: 'path'`, `required: true`.
- **Query Parameters**: Function parameters with scalar types (`str`, `int`, `float`, `bool`, `UUID`, etc.) or explicit `Query(...)`; `in: 'query'`.
- **Header Parameters**: `Header(...)` marked as `in: 'header'`; supports `convert_underscores` (converting `_` to `-` by default).
- **Body & Form Parameters**:
  - Pydantic models (`BaseModel`) inferred as request body (`in: 'body'`).
  - Single model parameter represents request body directly; multiple body models or `Body(embed=True)` embed by name.
  - `Form(...)` and `File(...)` / `UploadFile` inferred as body/form inputs.
- **Pydantic Models**:
  - Full static field extraction (name, type, defaults, constraints like `ge`, `le`, `min_length`, `max_length`).
  - Wire name alias override via `Field(alias="wire_name")`.
  - Multi-level class inheritance across files (`class SubModel(BaseModel)`).
  - Pydantic v1 (`class Config`) and v2 (`model_config = ConfigDict(...)`) support.
- **Dependencies Contributing Inputs**:
  - `Depends(dep_func)` parses parameter signatures of dependency functions and contributes query/header inputs.
  - `Depends(CommonQueryParams)` reads class `__init__` parameters.
  - Recursive dependency resolution with depth capping (10) and cycle detection (`MT-R002`).

---

## 4. Auth & Security Scopes

- **4-Level Scoping Composition**:
  1. App-level: `FastAPI(dependencies=[Depends(...)])`
  2. Router-level: `APIRouter(dependencies=[Depends(...)])`
  3. Include-level: `app.include_router(..., dependencies=[Depends(...)])`
  4. Route-level: `@app.get(..., dependencies=[...])` and handler parameters (`token = Depends(...)`)
  All four are composed, deduplicated, and preserved with source provenance.
- **Supported Schemes**:
  - `OAuth2PasswordBearer(tokenUrl=...)` -> `bearer`
  - `OAuth2AuthorizationCodeBearer(...)` -> `bearer`
  - `HTTPBearer()` -> `bearer`
  - `HTTPBasic()` -> `custom`
  - `APIKeyHeader(name=...)`, `APIKeyQuery(name=...)`, `APIKeyCookie(name=...)` -> `apiKey` / `cookie`
  - `Security(dep, scopes=[...])` -> records required security scopes.
  - Dependency function body inspection: detects `raise HTTPException(status_code=401|403)`.
  - `auto_error=False`: recorded with weak evidence note (`auto_error=False does not enforce authentication by itself`).
- **Auth Wording Policy**:
  - Endpoints without detected authentication evidence carry fixed wording: `"no auth evidence found"` and `"A proxy or gateway may still protect it."` Never labeled "unprotected" or "public".

---

## 5. Fixture & Test Coverage

| Test Suite | Tests | Purpose |
| :--- | :--- | :--- |
| `fixture-goldens.test.ts` | 33 fixtures | Strict golden regression tests for all 33 baseline fixtures |
| `detection.test.ts` | 4 tests | Manifests (`requirements.txt`, etc.), negative checks, multi-app discovery |
| `routes-advanced.test.ts` | 5 tests | `add_api_route`, WebSockets, static loop unrolling, dynamic loops, mounts |
| `pydantic.test.ts` | 4 tests | Pydantic field constraints, aliases, class inheritance, nested models |
| `dependencies.test.ts` | 3 tests | Function dep inputs, class dep `__init__` inputs, cycle detection |
| `auth-advanced.test.ts` | 3 tests | OAuth2 schemes, `auto_error=False` notes, `HTTPException(401)` checks |
| `safety.test.ts` | 3 tests | Canary non-execution guarantee, syntax error handling (`MT-P001`), Python 2 handling |
| **Total** | **55 tests / fixtures** | **100% passing across the entire test matrix** |

---

## 6. Known Limitations

1. **Shared Parser Packaging (`parser-wasm`)**:
   `packages/parser-wasm` was planned in P1 spec but is not yet implemented in the repository. The engine implements a clean, robust, pure TypeScript static parser and tokenizer for Python AST constructs, requiring zero external dependencies.
2. **Dynamic Pydantic Model Creation**:
   Models dynamically created via `pydantic.create_model(...)` at runtime cannot be evaluated statically and are marked with fallback object schemas.
3. **Type-Checking-Only Forward References**:
   Forward references gated inside `if TYPE_CHECKING:` guards in external libraries are unresolved statically and marked with `uncertain` types.

---

## 7. Oracle Plan (Deferred)

When the testing oracle is activated:
1. Pinned FastAPI environment via a test runner virtual environment (`pytest`, `httpx`, `fastapi`).
2. Dump `[(r.path, sorted(r.methods)) for r in app.routes if isinstance(r, APIRoute)]` and `app.openapi()` as JSON.
3. Compare Mantis route list and parameter schemas against OpenAPI code output, strictly excluding default framework routes (`/docs`, `/redoc`, `/openapi.json`).
4. Skip tests gracefully with `"SKIPPED: python or fastapi not found"` when Python runtime is unavailable.
