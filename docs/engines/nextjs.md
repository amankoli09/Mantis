# Completion checklist

- [x] DETECTION: dependency and recognised routing roots
- [x] APP ROUTER ROUTES: handler exports, methods, re-exports, wrappers, and metadata
- [x] PREFIXES AND PATH RULES: segments, groups, private folders, parallel/intercepting diagnostics, conflicts, and next.config
- [ ] PAGES ROUTER API ROUTES: filesystem paths, method forms, bodyParser config, and unknown methods
- [ ] INPUTS: App Router and Pages Router bodies, query, headers, cookies, params, and validation
- [ ] AUTH: middleware/proxy matcher scope, NextAuth/Auth.js, Clerk, Supabase, redirects, sessions, and wrappers
- [ ] EFFECTS: destructive/write/read detection with Express/Fastify-equivalent evidence
- [ ] DIAGNOSTICS AND DETERMINISM: parse, dynamic/unresolvable patterns, bounded reads, sorting, and model validation
- [ ] FIXTURES: at least 30 small fixtures with scanner-generated, reviewed strict goldens
- [ ] CHARTER AND FINALIZATION: framework version, limitations, oracle plan, final report, and completion marker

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

- Re-exported App Router handlers and handler-map Pages Router methods require
  cross-module dataflow and are currently reported only when locally evident.
- Dynamic `next.config` exports, tRPC route handlers, server actions,
  `zod-form-data`, and `next-safe-action` are intentionally not executed and
  remain uncertain/out of scope.
- Matcher implementation covers strings, arrays, parameters, catch-alls and
  the common negative-lookahead form; other regex constructs are conservative.

### Oracle plan (later)

An independent path-rule test will compare each fixture with the scanner. A
separate `test:oracle:next` package will run `next build` and compare the route
list with routes-manifest, app-paths-manifest, pages-manifest and
app-path-routes-manifest, plus middleware-manifest matcher results.
