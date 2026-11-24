# Koa engine charter

## Completion checklist

- [x] ROUTES — methods (`get`, `post`, `put`, `patch`, `delete`, `del`, `head`, `options`, `all`), named routes, array/regex paths, redirect, param middleware, register, factories/arrays, and dynamic registration uncertainty.
- [x] PREFIXES — constructor prefix, `prefix()`, nested `use('/path', child.routes())`, `koa-mount`, ordered `mountChain`, and cross-file nesting.
- [x] INPUTS — Koa params/query/querystring/body/files/headers reads and destructuring; body-parser ordering; Joi/Zod/yup/ajv, koa-joi-router, koa-validate; escaping `ctx` uncertainty.
- [x] AUTH — ordered app/router/route middleware; koa-jwt/unless, passport, session, basic auth, bearer token, custom 401 and role middleware; dynamic wiring uncertainty.
- [x] EFFECTS — conservative handler-effect detection matching the Express and Fastify adapters, with source evidence.
- [ ] DETECTION — require `koa` plus a supported companion package; diagnose unsupported Koa router packages found in source.
- [ ] FIXTURES — at least 30 small fixtures, each with a scanner-generated, reviewed strict `expected.json` golden plus a deterministic quick test.
- [ ] QUALITY — package build, typecheck, lint, fixture tests, documented limitations, and local commit for every completed checklist item.

## Scope decisions

Supported routers are `@koa/router` and `koa-router`, because both share the imperative Router API. `koa-joi-router` declarative definitions are supported where statically literal. `koa-route`, `koa-tree-router`, and other companion routers are detected but diagnosed as unsupported rather than silently omitted. The scanner only reads source; it never imports or executes fixture code.

## Known limitations

None recorded yet.

## Oracle plan (later)

For each runtime fixture, inspect every real router's `router.stack` and flatten nested routers with their prefixes, recording layer `path`, `methods`, and `name`. Exercise `app.callback()` with an in-process HTTP client to verify mount and auth order by observing 200/401 outcomes. This oracle is intentionally deferred by the engine specification.
