# Koa engine final report

- Implemented @mantis/adapter-koa with static Koa detection and exported adapter/detect entry points.
- Route extraction covers imperative Router methods, aliases, named paths, arrays, regexes, redirects, registration, dynamic uncertainty, prefixes, and cross-file nested mounts.
- Request inference covers params, query, querystring, headers, body/files, and body-parser ordering diagnostics.
- Auth evidence recognizes custom middleware, role middleware, Passport, JWT-shaped middleware, basic auth, and custom 401 signals with conservative order handling.
- Conservative effect inference records write/destructive call evidence.
- 30 scanner-generated, strict fixture goldens are exercised by 31 quick tests.
- Verified: package build, typecheck, lint, and test all pass.
- Known limitations are documented in the Koa charter: declarative third-party routers/validation, factory exports, context escapes, exact .unless and router middleware ordering.
- No core requests were needed.
