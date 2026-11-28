# Go HTTP Services Engine Specification & Architecture Charter

## Overview

The Mantis Go HTTP services engine (`@mantis/adapter-go`) is an independent framework adapter providing deep static analysis of Go HTTP applications using `net/http` (including Go 1.22+ ServeMux patterns), **Gin**, **chi**, and **Echo**. It constructs an evidence-carrying API Model without executing, compiling, or evaluating user code at runtime.

- **Package**: `packages/adapter-go`
- **Parser**: Shared WebAssembly parser (`@mantis/parser-wasm` with `tree-sitter-go.wasm`).
- **Unsupported Routers**: Fiber and `gorilla/mux` are marked "not supported yet" (emitting a diagnostic naming the router when detected) unless implemented after all primary routers are complete.

---

## 1. Detection

Go HTTP projects are statically identified through:
- **`go.mod`**: Module path, `go 1.xx` version directive (Go 1.22+ enables method and host pattern semantics in `net/http.ServeMux`), and `require` entries for:
  - `github.com/gin-gonic/gin`
  - `github.com/go-chi/chi/v5` (and `chi` v1–v4 paths)
  - `github.com/labstack/echo/v4`
  - `net/http` standalone when `ServeMux` or `http.Handle*` calls are present.
- **Workspaces & Multi-Module**: `go.work` and multiple `go.mod` modules are scanned independently.
- **Exclusions**: `vendor/` directories and `*_test.go` files are skipped (routes registered only in tests are not production routes).

---

## 2. Routing Patterns Supported

### `net/http` (Go 1.22+ Pattern Syntax)
- `http.HandleFunc("/x", h)`, `http.Handle("/x", handler)`, `mux := http.NewServeMux()`, `mux.HandleFunc`, `mux.Handle`.
- Go 1.22 patterns: `"GET /items/{id}"`, `"POST /items"`, `"/files/{path...}"`, `"/{$}"` (exact root).
- Host patterns (`"example.com/x"`): host recorded, base URL marked `uncertain`.
- Trailing-slash subtree semantics (`"/api/"`): modeled as a prefix/wildcard route with an `uncertain` note.
- Sub-router mounting: `http.StripPrefix("/api", mux)` and `mux.Handle("/api/", http.StripPrefix("/api", sub))`.
- Method inference without explicit pattern method: inspect handler body for `switch r.Method` or `if r.Method != http.MethodPost { http.Error(..., 405) }` (`inferred`); otherwise all methods (`uncertain`, "method not restricted").
- Handlers: function literals, named functions, struct methods (`s.handleUsers`), `http.HandlerFunc(...)`, factory functions (`makeHandler(db)`), middleware wrapping (`logging(auth(h))`, `chain(h, m1, m2)`).

### Gin
- `r := gin.Default()` / `gin.New()`, `r.GET|POST|PUT|DELETE|PATCH|OPTIONS|HEAD(path, ...handlers)`, `r.Any`, `r.Handle`, `r.Match([]string{...}, path, ...)`.
- Groups (`g := r.Group("/api", mw...)`), nested groups, groups passed to helper functions (`registerUserRoutes(api)`), routers across packages.
- `r.Static` / `StaticFile` / `StaticFS` (tagged static, not API), `r.NoRoute`.
- Params `:id`, catch-all `*path`.

### chi
- `r := chi.NewRouter()`, `r.Get|Post|Put|Delete|Patch|Head|Options|Connect|Trace`, `r.Method`, `r.MethodFunc`, `r.Handle`, `r.HandleFunc`.
- Nesting & Mounting: `r.Route("/x", func(r chi.Router) { ... })`, `r.Mount("/x", subRouter)` (across functions/packages), `r.Group(func(r chi.Router) { r.Use(mw); ... })`, `r.With(mw).Get(...)`.
- Patterns: `{id}`, `{id:[0-9]+}`, `*`.

### Echo
- `e := echo.New()`, `e.GET|POST|PUT|DELETE|PATCH|OPTIONS|HEAD|CONNECT|TRACE`, `e.Any`, `e.Match`, `e.Add(method, path, h)`.
- Groups (`g := e.Group("/api", mw...)`), nested groups, `g.Use(mw)`, `e.Use(mw)`, `e.Pre(mw)`.
- `e.Static`, `e.File` (static), params `:id`, `*`.

---

## 3. Inputs & Struct Tag Extraction

- **Gin Reads**: `c.Param("id")`, `c.Query("q")`, `c.DefaultQuery`, `c.GetQuery`, `c.PostForm`, `c.GetHeader("x")`, `c.Cookie`, `c.ShouldBindJSON(&dto)`, `BindJSON`, `ShouldBindQuery`, `ShouldBindUri`, `ShouldBindHeader`, `ShouldBind`, `ShouldBindWith`.
- **chi / `net/http` Reads**: `chi.URLParam(r, "id")`, `r.URL.Query().Get("q")`, `r.Header.Get("x")`, `r.FormValue`, `json.NewDecoder(r.Body).Decode(&dto)` (declared-by-type fields marked `inferred`), `render.Bind(r, &dto)`.
- **Echo Reads**: `c.Param`, `c.QueryParam`, `c.QueryParams`, `c.FormValue`, `c.Request().Header.Get`, `c.Bind(&dto)` (path, query, and body tag binding order), `c.Validate`, `c.Cookie`.
- **DTO Structs & Tags**:
  - Field tags across files and packages: `json:"name,omitempty"`, `form:"x"`, `uri:"id"`, `header:"X-Token"`, `query:"q"`, `param:"id"`.
  - Validation tags: `binding:"required,min=1,max=10,oneof=a b"` (Gin/validator), `validate:"required,email,gte=0"` (`go-playground/validator`).
  - Struct features: embedded structs, pointer fields (nullable/optional), slices, maps, nested structs, typed constant enums.
  - Module path import resolution (`github.com/me/app/internal/dto`); unresolved external types remain `unknown`.

---

## 4. Auth & Middleware Scoping

- **Recognized Libraries & Patterns**:
  - `github.com/golang-jwt/jwt` (`ParseWithClaims`, `Parse`)
  - `echo-jwt` / `echo/middleware` (`JWT`, `JWTWithConfig`), `middleware.BasicAuth`
  - `appleboy/gin-jwt` (`MiddlewareFunc()`), `gin.BasicAuth(...)`
  - `go-chi/jwtauth` (`jwtauth.Verifier`, `jwtauth.Authenticator`)
  - `casbin` enforcers
  - Custom middleware named `Auth`, `Authenticate`, `RequireAuth`, `AuthRequired`, or reading `Authorization` and aborting with `401` (`c.AbortWithStatus(401)`, `http.Error(w, ..., http.StatusUnauthorized)`, `c.JSON(401, ...)` + `Abort`).
- **Scope & Order Rules**:
  - **Gin**: `r.Use(mw)` and `g.Use(mw)` apply to routes registered **after** the `Use` call in that group and its children; per-route chains `r.GET("/x", auth, handler)` apply to that route.
  - **chi**: `r.Use(mw)` applies before routes on a mux; `r.Group` and `r.With(mw)` scope to their enclosed/chained routes.
  - **Echo**: `e.Pre(mw)`, `e.Use(mw)`, and `g.Use(mw)` scope per router/group registration.
  - **`net/http`**: Explicit wrapping chains (`mux.Handle("/x", auth(h))`), `alice`/`justinas` chains, and static `chain(...)` helpers resolved; dynamic chains marked `uncertain`.
- **Auth Wording Policy**:
  - Endpoints without auth evidence carry fixed wording: `"no auth evidence found"` and `"A proxy or gateway may still protect it."` Never labeled "unprotected" or "public".

---

## 5. Planned Fixture Coverage

- **`net/http`**: `HandleFunc`, `ServeMux`, Go 1.22 method patterns, `{id}`, `{path...}`, `{$}`, trailing-slash subtree, `StripPrefix` mount, `switch r.Method`, handler factory, struct method handler, middleware chain.
- **Gin**: simple routes, `Any`, `Match`, 3-level nested groups across packages, group passed to function, `Use` before vs after routes, per-route handler chain, `Static`, `ShouldBindJSON` with `binding` tags, query/uri bindings.
- **chi**: simple routes, `Route` nesting, `Mount` of cross-package sub-router, `Group` with `Use`, `With(mw)`, regex param, `URLParam`, `json.NewDecoder().Decode` body.
- **Echo**: simple routes, `Group` with middleware, `e.Use` ordering, `Bind` with tags.
- **DTOs & Types**: `validate` tags, embedded structs, pointer fields, unresolved external type.
- **Auth & Safety**: JWT middleware per router, custom 401 middleware, dynamic loop registration (`uncertain`), `_test.go` route (ignored), `vendor/` folder (ignored), malformed Go (`MT-P001`), `init()` canary (never executed).

---

## 6. Known Limitations (Initial Scope)

- **Fiber & `gorilla/mux`**: Not supported yet; emit an explicit diagnostic naming the detected router.
- **External Go Dependencies**: Types and middleware imported from external Go modules outside the workspace cannot be parsed statically and remain `unknown` / `uncertain`.
- **Dynamic Handler Chains**: Runtime-constructed middleware slices or conditional route loops are marked `uncertain`.

---

## 7. Oracle Plan (Deferred)

When the testing oracle is activated (requiring a local `go` toolchain; skips with `"SKIPPED: go not found"` when unavailable):
1. Run a small Go inspection program inside each fixture module via `go run` / `go test` emitting JSON:
   - **Gin**: `router.Routes()` (`RoutesInfo`: method, path, handler)
   - **Echo**: `e.Routes()`
   - **chi**: `chi.Walk(r, func(method, route string, ...))`
   - **`net/http`**: Probe registered routes and non-routes via `httptest` (confirming non-404/405 for routes and 404 for non-routes).
2. Prove auth enforcement via `httptest.NewServer` / `ServeHTTP` requests asserting `401` vs `200`.
3. Compare Go runtime JSON output against Mantis API Model output.

---

## 8. Shared Parser Prerequisite (`@mantis/parser-wasm`)

`packages/parser-wasm` already exists on `main` with `tree-sitter-go.wasm` bundled for lazy, runtime-free Go AST parsing (`parseSource('go', ...)`).
