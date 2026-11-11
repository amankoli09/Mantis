# Fastify routing catalogue — proposed support decisions

Research for E2-01 / #92. Status: **decision table approved by the owner in the development conversation on 2026-11-10**.
This describes planned adapter behavior, not support available in the released CLI.
The disposable E2-00 spike is not a foundation to merge into main.

## Reproducible evidence

Verified with **Fastify 5.12.8**, using the private project in
[`research/fastify`](../../research/fastify/). Its exact development dependency
versions and transitive versions are recorded in its package manifest and lockfile.
No Mantis workspace dependency, production package, schema or golden was changed.

Run from the repository root:

```sh
npm --prefix research/fastify ci
npm --prefix research/fastify test
npm --prefix research/fastify run typecheck
```

Runtime checks execute our trusted synthetic fixtures only, use `inject()` rather
than sockets, have no `listen()` calls, and close each instance in `finally`.
Production scanning must never import or execute a target application.
The autoload check creates and removes its own synthetic plugin in a temporary directory.

Observed: **16 runtime tests passed**, zero failures; TypeScript provider and route
generic examples compiled with the isolated TypeScript **7.0.2** compiler. This is
not certification against Mantis's older compiler or every Fastify release.
Installed packages: `fastify-plugin` 6.0.1, `@fastify/autoload` 6.5.1,
`@fastify/jwt` 10.2.7, `@fastify/auth` 5.1.2, `@fastify/basic-auth` 6.3.1,
`@fastify/bearer-auth` 10.1.4, `@fastify/type-provider-typebox` 6.3.0,
`fastify-type-provider-zod` 7.0.0, `zod` 4.6.7, `@sinclair/typebox` 0.34.52.

## Reading the decisions

**Supported** means proposed for the full adapter, subject to implementation and
fixture proof. **Uncertain** means preserve discovered route evidence but do not
claim a resolved path, schema or protection. **Out** means no implementation in
the initial adapter; the listed warning must still be surfaced at the recognized
construct. Warning text below is a requirement, not an added diagnostic code.
Any new diagnostic codes or schema diffs require separate review.

When a dynamic construct hides even the route declarations, report incomplete
discovery at its source. Do not invent an endpoint, promise exhaustive discovery,
or treat absence from the scan as proof that no route exists.

Each F-ID below is a planned E2-08 fixture pair (JavaScript and TypeScript where
applicable), not a claim that production extraction tests already exist. Runtime
test names correspond to [`behavior.check.mjs`](../../research/fastify/behavior.check.mjs).

## Routes and matching

| ID / minimal example | Observed behavior and source | Proposed decision and user-visible fallback | Proof / planned fixture |
| --- | --- | --- | --- |
| F01 `app.get('/x', opts, handler)` | Returns 200 in runtime test 1. [Routes](https://fastify.dev/docs/latest/Reference/Routes/) | Supported with verified receiver, literal path and known method. Unresolved receiver: warn about incomplete route discovery. | `shorthand, route objects, method arrays and all register callable routes`; F01 shorthand twins. |
| F02 `app.route({method:['GET','POST'],url:'/x',handler})` | Both methods return 200. [Routes](https://fastify.dev/docs/latest/Reference/Routes/) | Supported for static object and method arrays; dynamic method/url remains uncertain with source reason. | Same test; F02 literal/constant/object-spread twins. |
| F03 `app.all('/x', handler)` | Registered method set equals installed `supportedMethods`: DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT, QUERY, TRACE; injected TRACE returns 200. [Routes](https://fastify.dev/docs/latest/Reference/Routes/) | Uncertain coverage: current API Model excludes QUERY and TRACE. Preserve representable routes and warn that these additional methods are omitted, pending an approved schema decision. Do not silently truncate `all`. | `all expands the installed supported method set including TRACE`; F03 method/model capability review. |
| F04 `app.get('/users/:id', handler)` | Injected parameter is `abc`. [Routes](https://fastify.dev/docs/latest/Reference/Routes/) | Supported; path parameters retain source evidence. | `parametric, regex and wildcard paths preserve distinct matching semantics`; F04 parameters. |
| F05 `app.get('/numbers/:id(^\\d+)', handler)` | Numeric sample matches; alphabetic sample is 404. [Routes](https://fastify.dev/docs/latest/Reference/Routes/) | Uncertain for request generation until regex constraints are preserved; never strip regex and claim equivalent matching. | Same test; F05 regex path and planner handling. |
| F06 `app.get('/files/*', handler)` | Nested suffix matches. [Routes](https://fastify.dev/docs/latest/Reference/Routes/) | Uncertain for request generation until wildcard sample behavior is designed; retain raw path and warning. | Same test; F06 wildcard samples. |
| F07 `app.get('/x', handler)` | HEAD is created by default; an explicit HEAD registered before GET keeps its own handler. [Routes](https://fastify.dev/docs/latest/Reference/Routes/) | Supported: include generated HEAD with inferred provenance; distinguish declared and derived routes. Registration order must be retained. | HEAD opt-out and `an explicitly declared HEAD handler overrides generated behavior` tests; F07 reverse registration order remains planned. |
| F08 `Fastify({exposeHeadRoutes:false})`; `get('/x',{exposeHeadRoute:false},h)` | Each opt-out returns HEAD 404 in tested cases. [Factory](https://fastify.dev/docs/latest/Reference/Server/) | Supported for literal options; unresolved options require a warning that implicit HEAD coverage is uncertain. | Same test; F08 global/local option combinations. |
| F09 `Fastify({routerOptions:{ignoreTrailingSlash:true,caseSensitive:false}})` | Defaults distinguish case/slashes; shown options match `/case/` for `/Case`. [Factory](https://fastify.dev/docs/latest/Reference/Server/) | Uncertain alias semantics until matching policy has a model-preserving representation; preserve source route and disclose aliases instead of duplicating guessed paths. | Default-matching and `routerOptions` tests; F09 options and older top-level compatibility behavior (latter NOT VERIFIED). |
| F10 `register(plugin,{prefix:'/api'})`; `get('/',{prefixTrailingSlash:'slash'},h)` | Default `both` matches bare/slash; `slash` and `no-slash` select one. [Routes](https://fastify.dev/docs/latest/Reference/Routes/) | Supported for static prefix/root options; dynamic prefix makes affected paths uncertain. | `nested plugin prefixes compose and prefixTrailingSlash controls root aliases`; F10 all three modes. |

## Registration and discoverability

| ID / minimal example | Observed behavior and source | Proposed decision and user-visible fallback | Proof / planned fixture |
| --- | --- | --- | --- |
| F11 `app.register(p,{prefix:'/api'})`; inside `p`, `register(q,{prefix:'/v1'})` | `/api/v1/items` matches; `/items` does not. [Plugins](https://fastify.dev/docs/latest/Reference/Plugins/) | Supported for statically resolvable plugin functions and prefixes; retain full source chain. | Nested-prefix test; F11 three-level prefixes and repeated registration. |
| F12 `app.register(importedPlugin)` | External `.cjs` plugin works through the autoload experiment. [Plugins](https://fastify.dev/docs/latest/Reference/Plugins/) | Supported for static imports/exports; unresolved import warns about incomplete discovery and marks any found child routes uncertain. | Autoload external-file test; F12 direct ESM/CJS/barrel plugin registration remains planned. |
| F13 `app.register(fp(plugin),{prefix:'/ignored'})` | Default wrapper exposes parent decoration and ignores this prefix; `encapsulate:true` restores prefix and isolation in our test. [fastify-plugin](https://github.com/fastify/fastify-plugin) | Supported only when wrapper and its options resolve. Unknown encapsulation makes prefix/auth ancestry uncertain. | Both fastify-plugin runtime tests; F13 wrapper/options variants. |
| F14 `app.register(autoload,{dir})` | A `users/index.cjs` plugin yields `/users/list`. [autoload](https://github.com/fastify/fastify-autoload) | Out of initial static expansion. Warn “Autoload may register routes not included in this scan” at registration; discovered child declarations cannot be labelled fully mounted. | `autoload directory prefixes and external plugin files are observable`; F14 directory/options/hooks variants. |
| F15 `if (enabled) app.get('/x',h)` | False condition yields 404. [Plugins](https://fastify.dev/docs/latest/Reference/Plugins/) | Uncertain unless a supported constant condition is proven. Warn about conditional reachability and preserve source condition; never mark an arbitrary branch confirmed. | `conditional and loop registration change the actual route set`; F15 branches. |
| F16 `for(const n of names) app.get('/loop/'+n,h)` | Synthetic loop registers two paths. [Routes](https://fastify.dev/docs/latest/Reference/Routes/) | Out of initial runtime-dependent loop expansion. Warn “Loop-generated routes may be incomplete”; never claim no routes from an unresolved collection. | Same test; F16 literal and dynamic collections. |

## Hooks, authentication and schemas

| ID / minimal example | Observed behavior and source | Proposed decision and user-visible fallback | Proof / planned fixture |
| --- | --- | --- | --- |
| F17 `addHook('onRequest',h)`, `preValidation`, `preHandler` | Observed lifecycle order and sibling isolation. [Hooks](https://fastify.dev/docs/latest/Reference/Hooks/) | Supported hook provenance and scope; hook presence alone is not proof of authentication. Unresolved functions remain unknown. | `hook order, route hooks, decorators and sibling encapsulation`; F17 nested/sibling hooks. |
| F18 `get('/x',{preHandler:app.authenticate},h)` | Decorator executes after inherited preHandler in this fixture. [Decorators](https://fastify.dev/docs/latest/Reference/Decorators/) | Supported static decorator binding; auth evidence requires inspecting known guard behavior, not trusting a name. Otherwise show “no auth evidence found” and existing proxy/gateway caveat. | Same test; F18 shadowed decorator and same-name non-auth function. |
| F19 `register(jwt,opts)`; route `onRequest:req=>req.jwtVerify()` | Packages register; uncredentialed JWT-protected request returns 401. [JWT](https://github.com/fastify/fastify-jwt), [auth](https://github.com/fastify/fastify-auth), [basic-auth](https://github.com/fastify/fastify-basic-auth), [bearer-auth](https://github.com/fastify/fastify-bearer-auth) | Uncertain auth until plugin options and route-scoped enforcement are resolved; registration alone never proves every route protected. | `installed auth plugins register; JWT route hook actually rejects missing token`; F19 actual basic/bearer enforcement and auth AND/OR semantics NOT VERIFIED. |
| F20 `schema:{body,querystring,params,headers,response}` | Missing input is 400; response serialization omits an extra field. [Validation](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/) | Supported literal JSON Schema subset with declared provenance. Preserve `$ref` or warn when unresolved; custom compiler behavior stays unknown. | `JSON Schema validates inputs and response serialization excludes extra fields`; F20 refs, composition and custom compilers. |
| F21 `withTypeProvider<TypeBoxTypeProvider>()`; `Type.Object(...)` | Runtime validation and typed body example pass. [Type providers](https://fastify.dev/docs/latest/Reference/Type-Providers/) | Supported recognized TypeBox constructors only; arbitrary calls stay unknown with a schema warning. | Type-provider runtime test and `types.ts`; F21 static conversion and unsupported constructors. |
| F22 `withTypeProvider<ZodTypeProvider>()`; custom compilers; `z.object(...)` | Runtime validation passes with installed Zod compilers; type example compiles. [Zod provider](https://github.com/turkerdev/fastify-type-provider-zod) | Uncertain until compiler setup and supported Zod subset resolve; never execute refinements/transforms or assume types configure validation. | Same runtime/type tests; F22 transforms, refs and scoped compilers. |
| F23 `get<{Params:{id:string}}>('/x/:id',h)` | Type checker enforces string; negative assignment is rejected. [TypeScript](https://fastify.dev/docs/latest/Reference/TypeScript/) | Supported declared type provenance; TypeScript types alone are not runtime validation evidence. Unsupported generics warn and retain unknown type. | `types.ts`; F23 aliases/imports/generics and runtime mismatch. |

## Trusted oracle, decisions and limits

| ID / minimal example | Observed behavior and source | Proposed decision and user-visible fallback | Proof / planned fixture |
| --- | --- | --- | --- |
| F24 `await app.inject('/x')` | Requests run without listening; instances close in `finally`. [Testing](https://fastify.dev/docs/latest/Guides/Testing/) | Supported only for our trusted fixture oracle; out for user applications. Production must say scanning does not execute the app. | All runtime checks; F24 oracle isolation. |
| F25 `addHook('onRoute',capture)`; `printRoutes()` | Observer sees generated HEAD; printer includes route label. [Hooks](https://fastify.dev/docs/latest/Reference/Hooks/), [Factory](https://fastify.dev/docs/latest/Reference/Server/) | Supported trusted observation. Use structural captured routes for equality, printer for debugging; no production runtime introspection. | HEAD test; F25 constraints, route ordering and method arrays. |

The observed facts above come from the named tests; support choices are engineering
proposals. In particular, `all()` outside the model's method enum, aliases,
constraints, autoload, dynamic registration, compiler scope and plugin wrappers
need explicit owner decisions. Future fixture coverage must include unsupported
cases and show warnings, not just successful extraction.

**NOT VERIFIED:** explicit HEAD declared after GET,
direct ESM plugin import, all autoload options, auth composition,
real-world Fastify accuracy, runtime schema/TypeScript parity across versions,
the actual extraction of any row by a production Fastify adapter, and Gate A.

Gate A still requires three outside Express testers and triaged feedback before
shipping implementation E2-02 through E2-10. Research alone does not satisfy it.
Owner approval of the decision table is recorded above; implementation and Gate A
remain separate requirements. No production support or new diagnostic codes are
authorized by this catalogue.

## Validation on 2026-11-10

`pnpm build`, `pnpm typecheck` and `pnpm lint` each exited 0. The build retained
the existing Next.js multiple-lockfile and ESLint-plugin warnings. Lint initially
reported a missing Node console import in the research script; it passed after
that import was added. `pnpm exec vitest run --maxWorkers=2` printed:

```text
Test Files  95 passed (95)
     Tests  904 passed (904)
  Duration  19.02s
```

The separate research `npm test` printed:

```text
tests 16
pass 16
fail 0
duration_ms 376.736375
```

`npm run typecheck` in the research project exited 0. The initial invocation used
file arguments with TypeScript 7, which rejected that form when a parent config
exists; the checked-in isolated tsconfig fixes that configuration error.

`pnpm pack:smoke` printed:

```text
Tarball created: mantis-0.2.0-alpha.0.tgz (277.8 KB)
Whitelist enforced: 15 items verified with 0 forbidden files.
Pack smoke test PASSED successfully!
```

Only documentation and the private research project are added. Root/package
manifests, workspace lockfile, production code, API Model/config/report/session
schemas, diagnostic codes and Express goldens remain unchanged.
