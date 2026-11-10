# E2-08 fixture checklist (proposed)

Derived from the [E2-01 catalogue](./fastify.md); pending owner approval.
These are future production-adapter tests, not completed extraction coverage.
Pair JS/TS fixtures, hand-reviewed expected routes and diagnostics, and the trusted
Fastify oracle. Keep the oracle out of the distributed CLI and never run it on
user projects. Lock the framework version and compare method/path multisets, not
only sets, so duplicate registrations and missing generated routes remain visible.

- [ ] F01 shorthand signatures and a same-name non-Fastify receiver.
- [ ] F02 route objects, arrays, constants, spreads and dynamic methods/URLs.
- [ ] F03 `all()` with QUERY/TRACE: explicit unsupported-method warning until a model decision is approved.
- [ ] F04 path parameters with declared and inferred provenance.
- [ ] F05 regex paths and bounded generation; unsupported constraints warn.
- [ ] F06 wildcard paths, safe samples and unresolved samples.
- [ ] F07 generated HEAD plus explicit HEAD before and after GET.
- [ ] F08 global/local HEAD settings, including unresolved options.
- [ ] F09 default matching, case/slash options and unresolved matching policy.
- [ ] F10 prefix root with both/slash/no-slash and router options interaction.
- [ ] F11 three plugin levels, prefixes, duplicate registration and shared plugin reuse.
- [ ] F12 ESM/CJS/barrel imported plugins and unresolved imports.
- [ ] F13 fastify-plugin default/encapsulate wrappers and unknown metadata.
- [ ] F14 autoload directory options, hooks and explicit discovery-incomplete diagnostics.
- [ ] F15 statically known and runtime-dependent conditions.
- [ ] F16 literal and unknown loop collections; no silently omitted dynamic routes.
- [ ] F17 inherited lifecycle hooks, sibling isolation, ordering and async guards.
- [ ] F18 decorator shadowing, unresolved names and misleading authenticate names.
- [ ] F19 JWT, basic, bearer and auth AND/OR composition; registration alone is insufficient evidence.
- [ ] F20 literal JSON Schema, shared refs, composition and custom compiler overrides.
- [ ] F21 supported TypeBox constructors, unknown calls and provider scope.
- [ ] F22 Zod subset, transforms/refinements, compiler registration and scope.
- [ ] F23 TypeScript aliases/imports/generics, declared provenance and runtime mismatch.
- [ ] F24 oracle inject isolation, time bounds, cleanup and no listening sockets.
- [ ] F25 structural onRoute observation, generated methods, ordering and route constraints.

Each unsupported example must assert the exact approved warning, its source
location, uncertainty and the absence of fabricated confirmed routes. Diagnostics
and schema changes need their own exact proposed diff and approval.
