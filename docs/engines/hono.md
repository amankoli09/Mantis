# Hono engine charter

## Completion checklist

- [x] Routes: shorthand verbs, `all`, `on` method/path arrays, chained definitions, and multiple handlers.
- [x] Routes: nested `route()`, `basePath`, generic Hono instances, and foreign `mount()` uncertainty.
- [x] Routes: named, optional, regex, wildcard, strict trailing-slash, and multi-parameter paths preserve source evidence or uncertainty.
- [x] Routes: cross-file sub-app exports/imports, factory-built apps, and `hono/factory` APIs.
- [x] Routes: RPC `AppType` exports do not hide statically declared chains; dynamic registration is uncertain.
- [x] Prefixes: nested `route()` and `basePath()` chains retain mount provenance; computed prefixes are uncertain.
- [x] Inputs: all `c.req` reads and `valid()` locations.
- [x] Inputs: `validator`, Zod, Valibot, standard-schema and TypeBox validators.
- [x] Inputs: declared `c.req.json<T>()` request-body types.
- [x] Auth: ordered `app.use`, wildcard/parameter pattern coverage, and scoped sub-app middleware.
- [ ] Auth: JWT, JWK, Basic, Bearer, Clerk, OAuth, Firebase, and custom 401/HTTPException evidence.
- [ ] Auth: evidence-backed `except`/`unless` exemptions and uncertain dynamic patterns.
- [ ] Effects detection: outbound clients, filesystem, databases, queues, and email.
- [ ] At least 30 fixtures with strict goldens.
- [x] Oracle plan (later) documented; no runtime oracle is built in this phase.

Verified framework source shape: Hono 4.x (static syntax only; applications are never imported or executed).

## Supported

`Hono` imports, static `new Hono()` instances, `basePath`, direct shorthand routes,
`all`, `on` method/path arrays, chained route calls, literal and resolved-constant
paths, path parameters, and request `param`, `query`, `queries`, `header`, `json`,
`parseBody`, `formData`, and `valid` reads. Dynamic paths, conditional/loop routes,
foreign mounts, and wildcard/regex route semantics are retained as uncertain evidence.

| Fixture | Coverage |
| --- | --- |
| `simple` | base path, GET/POST, path parameter, JSON body |

## Known limitations

- Cross-file `route()` sub-apps, factory-created apps, `createHandlers`, validators,
  generic request body types, effects, and Hono middleware/auth scope are not yet
  extracted. Their absence is not evidence of no authentication; a proxy or gateway
  may still protect the route.
- Hono regex, wildcard and strict trailing-slash behavior is represented as uncertain.
- The model has no separate representation for Hono's `notFound`, `onError`, or
  foreign mounted handlers.

## Oracle plan (later)

Use a development-only Hono fixture runtime to compare static routes with `app.routes`;
separate middleware entries from route handlers, then use `app.request()` for 200/401
scope checks. Add a mutation check for every fixture. This oracle is intentionally not
implemented in this engine phase.

## Dependencies

The adapter uses the workspace's existing Babel parser/traversal packages to inspect
syntax without evaluating target code. No Hono runtime dependency is introduced.
