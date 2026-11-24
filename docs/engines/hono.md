# Hono engine charter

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
