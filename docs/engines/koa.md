# Koa and routers engine charter

**Status:** planned; not supported yet. **Language:** JavaScript / TypeScript. **Tier:** not assessed; do not advertise Tier 2. **Installed framework version and oracle:** NOT VERIFIED. These decisions describe implementation targets, not current scanner behavior.

Official references: [Koa](https://koajs.com/) · [Koa router](https://github.com/koajs/router).

## Routing and evidence catalogue

| Pattern                     | Minimal example                           | Intended decision                                                                                                  | Proving fixture                                     |
| --------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| Router definitions          | `router.get('/users', h)`                 | Planned: Support statically bound `@koa/router` and `koa-router`; test named routes and allowedMethods separately. | `direct, named, allowed-methods` (planned)          |
| Prefixes and nested routers | `new Router({ prefix: '/api' })`          | Planned: Resolve `router.prefix` and mounted router middleware when proven; unresolved composition is uncertain.   | `prefix, nested-router` (planned)                   |
| Input access                | `ctx.params.id`, `ctx.request.body`       | Planned: Record param, query, header and body access; body parser presence alone does not prove a schema.          | `inputs, body-parser` (planned)                     |
| Middleware order            | `app.use(auth); app.use(router.routes())` | Planned: Use proven order and scope; do not infer enforcement solely from a middleware name.                       | `auth-before, auth-after, sibling-router` (planned) |

Every row and fixture above is planned. A claim becomes supported only after a pinned real-framework fixture and oracle demonstrate it. Unresolved, conditional, loop-generated and unsupported declarations must preserve uncertainty or produce a source-located diagnostic; never turn missing evidence into a negative claim.

## Authentication and scope

Use source provenance and the applicable framework-specific rows above. A name, import or registration alone is not proof of authentication. Preserve middleware and guard scope and ordering when established; otherwise report “no auth evidence found” and explain that a proxy or gateway may still protect the route. The scoping rules in this charter are requirements to prove, not observed results.

## Fixture and oracle plan

Create tracked fixtures for every catalogue row, plus negative cases, malformed syntax, dynamic constructs, repeatability and source locations. Compare registered method/path pairs with the real router stack and exercise middleware ordering through in-process requests; close test servers in finally.

The oracle runs only our trusted fixtures locally, never user applications. A route mutation must cause comparison failure. Until fixtures are created, their count, version, oracle result and scope evidence are **NOT VERIFIED**. No framework or oracle fixture may enter a published tarball.

## Integration and limits

Implement the adapter in its own package or documented module, with lazy selection; share generic model and runner code only. Use bounded reads and contain parser errors. Apply the shared [engine structure and local gates](./README.md); add a user-facing page only when its status can be stated accurately. Do not ship or label this engine Experimental until the stated local gates and scope-specific oracle are satisfied.
