# Hono engine charter

**Status:** planned; not supported yet. **Language:** JavaScript / TypeScript. **Tier:** not assessed; do not advertise Tier 2. **Installed framework version and oracle:** NOT VERIFIED. These decisions describe implementation targets, not current scanner behavior.

Official references: [Routing](https://hono.dev/docs/api/routing) · [Middleware](https://hono.dev/docs/guides/middleware).

## Routing and evidence catalogue

| Pattern                       | Minimal example                                         | Intended decision                                                                                                                | Proving fixture                                |
| ----------------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Direct and chained routes     | `app.get('/users', h)`, `app.on('POST', '/users', h)`   | Planned: Discover literal methods and paths; verify `all` method expansion against the installed version.                        | `direct, methods, chain` (planned)             |
| Nested applications           | `app.route('/api', sub)`, `app.basePath('/v1')`         | Planned: Resolve static prefixes and preserve registration order; dynamic mounts are uncertain.                                  | `nested, base-path, dynamic-mount` (planned)   |
| Requests and validation       | `c.req.param('id')`, `c.req.query('q')`, `c.req.json()` | Planned: Record accessed inputs; treat validator/Zod schemas as declared only when statically resolved.                          | `inputs, validation` (planned)                 |
| Middleware and authentication | `app.use('/admin/*', jwt(...))`                         | Planned: Associate evidence only with matched paths and proven registration order; unknown matcher or handler remains uncertain. | `middleware-scope, middleware-order` (planned) |

Every row and fixture above is planned. A claim becomes supported only after a pinned real-framework fixture and oracle demonstrate it. Unresolved, conditional, loop-generated and unsupported declarations must preserve uncertainty or produce a source-located diagnostic; never turn missing evidence into a negative claim.

## Authentication and scope

Use source provenance and the applicable framework-specific rows above. A name, import or registration alone is not proof of authentication. Preserve middleware and guard scope and ordering when established; otherwise report “no auth evidence found” and explain that a proxy or gateway may still protect the route. The scoping rules in this charter are requirements to prove, not observed results.

## Fixture and oracle plan

Create tracked fixtures for every catalogue row, plus negative cases, malformed syntax, dynamic constructs, repeatability and source locations. Inspect the real application route table and issue in-process requests through `app.request()` to prove path-pattern and middleware order. Compare the complete method/path multiset, including generated methods where applicable.

The oracle runs only our trusted fixtures locally, never user applications. A route mutation must cause comparison failure. Until fixtures are created, their count, version, oracle result and scope evidence are **NOT VERIFIED**. No framework or oracle fixture may enter a published tarball.

## Integration and limits

Implement the adapter in its own package or documented module, with lazy selection; share generic model and runner code only. Use bounded reads and contain parser errors. Apply the shared [engine structure and local gates](./README.md); add a user-facing page only when its status can be stated accurately. Do not ship or label this engine Experimental until the stated local gates and scope-specific oracle are satisfied.
