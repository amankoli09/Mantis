# Completion checklist

- [x] DETECTION: dependency and recognised routing roots
- [x] APP ROUTER ROUTES: handler exports, methods, re-exports, wrappers, and metadata
- [x] PREFIXES AND PATH RULES: segments, groups, private folders, parallel/intercepting diagnostics, conflicts, and next.config
- [x] PAGES ROUTER API ROUTES: filesystem paths, method forms, bodyParser config, and unknown methods
- [x] INPUTS: App Router and Pages Router bodies, query, headers, cookies, params, and validation (schema extraction limitations below)
- [x] AUTH: middleware/proxy matcher scope, NextAuth/Auth.js, Clerk, Supabase, redirects, sessions, and wrappers (complex Clerk/Supabase scoping limitations below)
- [x] EFFECTS: destructive/write/read detection with Express/Fastify-equivalent evidence
- [x] DIAGNOSTICS AND DETERMINISM: parse, dynamic/unresolvable patterns, bounded reads, sorting, and model validation
- [x] FIXTURES: at least 30 small fixtures with scanner-generated, reviewed strict goldens
- [x] CHARTER AND FINALIZATION: framework version, limitations, oracle plan, final report, and completion marker

# Next.js route-handlers engine

## Charter

Verified against Next.js 16 documentation (retrieved 2026-11-24): Route Handlers
support GET, HEAD, POST, PUT, PATCH, DELETE and OPTIONS; `route.ts` conflicts
with `page.tsx` in the same segment. Next.js 16 calls Middleware "Proxy" but
retains the deprecated middleware convention.

### Routing patterns supported

`app/` and `src/app/` route handlers, static, dynamic, catch-all, optional
catch-all, route groups, private folders, and configured static `basePath`.
Named method exports and wrapped exported constants are collected. Metadata
exports are ignored. Parallel and intercepting route segments are reported as
unsupported diagnostics; page/route segment conflicts are reported.

### Fixture coverage

| Fixture | Coverage |
| --- | --- |
| app-router-basic | static GET, private exclusion |
| pages-router | methods, dynamic segment, unknown method coverage |
| inputs | App Router body, query, header and dynamic parameter access |
| auth | matcher-scoped NextAuth getToken middleware evidence |
| effects | destructive Prisma-style method signal |
| generated | 30 strict scanner-derived route, path, config, middleware, Pages Router, and malformed-source cases |

### Auth and scoping

The scanner never claims a route is public: absent evidence is rendered as
"no auth evidence found. A proxy or gateway may still protect it." Middleware
and Proxy matcher support is recorded per endpoint.

### Known limitations

- Only relative, same-project App Router handler re-exports are resolved; barrel
  re-exports and computed module specifiers remain locally-evident only.
- Validation calls are detected as request-body use, but the Next.js adapter
  does not yet import the Express Zod/Joi/yup/valibot schema extractor; inferred
  schemas are therefore not emitted. `zod-form-data` and `next-safe-action`
  server actions are out of scope.
- Dynamic `next.config` functions are never run; rewrites, redirects and
  headers make routes uncertain. Dynamic i18n configuration is not expanded.
- tRPC route handlers are reported uncertain with `MT-I001`; their procedure
  routing is outside filesystem-route analysis.
- Matcher support covers literal strings, arrays, named parameters, catch-alls
  and the common negative-lookahead form. Complex regex, dynamic Clerk public
  route lists, and Supabase session scoping are conservative/uncertain.

### Oracle plan (later)

An independent path-rule test will compare each fixture with the scanner. A
separate `test:oracle:next` package will run `next build` and compare the route
list with routes-manifest, app-paths-manifest, pages-manifest and
app-path-routes-manifest, plus middleware-manifest matcher results.
