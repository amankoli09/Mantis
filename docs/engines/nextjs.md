# Next.js route handlers engine charter

**Status:** planned; not supported yet. **Language:** JavaScript / TypeScript. **Tier:** not assessed; do not advertise Tier 2. **Installed framework version and oracle:** NOT VERIFIED. These decisions describe implementation targets, not current scanner behavior.

Official references: [Route handlers](https://nextjs.org/docs/app/getting-started/route-handlers) · [Pages API routes](https://nextjs.org/docs/pages/building-your-application/routing/api-routes) · [Proxy](https://nextjs.org/docs/app/getting-started/proxy).

## Routing and evidence catalogue

| Pattern                        | Minimal example                                        | Intended decision                                                                                                                                  | Proving fixture                                     |
| ------------------------------ | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| App route handlers             | `app/api/users/[id]/route.ts`: `export function GET()` | Planned: Map route files and exported HTTP methods; derive segments including dynamic and catch-all cases.                                         | `app-route, dynamic, catch-all` (planned)           |
| Route groups and configuration | `app/(group)/api/route.ts`                             | Planned: Omit route-group segments from URL; resolve static basePath. Parallel and intercepting routes are out of initial scope with a diagnostic. | `groups, base-path, unsupported-segments` (planned) |
| Pages API                      | `pages/api/users.ts` with `req.method`                 | Planned: Infer methods only for proven literal branches; otherwise report uncertain method coverage.                                               | `pages-methods, pages-dynamic` (planned)            |
| Proxy and authentication       | `middleware.ts` or `proxy.ts` matcher                  | Planned: Check supported version-specific conventions and matcher semantics; unresolved matcher or auth helper remains uncertain.                  | `proxy-matcher, auth-calls` (planned)               |

Every row and fixture above is planned. A claim becomes supported only after a pinned real-framework fixture and oracle demonstrate it. Unresolved, conditional, loop-generated and unsupported declarations must preserve uncertainty or produce a source-located diagnostic; never turn missing evidence into a negative claim.

## Authentication and scope

Use source provenance and the applicable framework-specific rows above. A name, import or registration alone is not proof of authentication. Preserve middleware and guard scope and ordering when established; otherwise report “no auth evidence found” and explain that a proxy or gateway may still protect the route. The scoping rules in this charter are requirements to prove, not observed results.

## Fixture and oracle plan

Create tracked fixtures for every catalogue row, plus negative cases, malformed syntax, dynamic constructs, repeatability and source locations. Compare fixture paths with an independent path-rule implementation and real `next build` route output. Verify the chosen pinned version and both middleware/proxy naming conventions; no user project is built during scanning.

The oracle runs only our trusted fixtures locally, never user applications. A route mutation must cause comparison failure. Until fixtures are created, their count, version, oracle result and scope evidence are **NOT VERIFIED**. No framework or oracle fixture may enter a published tarball.

## Integration and limits

Implement the adapter in its own package or documented module, with lazy selection; share generic model and runner code only. Use bounded reads and contain parser errors. Apply the shared [engine structure and local gates](./README.md); add a user-facing page only when its status can be stated accurately. Do not ship or label this engine Experimental until the stated local gates and scope-specific oracle are satisfied.
