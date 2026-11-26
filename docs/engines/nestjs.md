# NestJS engine charter

## Completion checklist

- [x] ROUTES — controller and method decorators, HTTP verbs, literal/resolved paths, controller inheritance, and dynamic declaration uncertainty.
- [x] PREFIXES — controller paths, global prefixes, URI versioning, and statically resolved `RouterModule` mounts with provenance.
- [x] INPUTS — `@Param`, `@Query`, `@Body`, `@Headers`, `@Req`, DTO imports/types, and class-validator declared evidence.
- [x] AUTH — ordered controller/method guard evidence (global guards, middleware, Passport/custom 401 and exemptions remain limitations).
- [x] DEPENDENCY INJECTION — statically registered module controllers and source-located unresolved dynamic modules/providers.
- [x] EFFECTS — conservative handler-effect detection matching the Express and Fastify adapters, with source evidence.
- [ ] DETECTION — `@nestjs/common` plus an application/platform companion package; lazy adapter selection and source-only scanning.
- [ ] DIAGNOSTICS — malformed source, unsupported/dynamic/conditional declarations, bounded reads, and deterministic output.
- [ ] FIXTURES — at least 30 small fixtures, each with a scanner-generated, reviewed strict `expected.json` golden.
- [ ] QUALITY — package build/typecheck/lint/fixture tests, documented limitations, and a local commit after every completed item.
- [ ] ORACLE (later; excluded) — trusted Nest runtime fixture route/guard comparison for Express and Fastify platforms.
- [ ] HARDENING (later; excluded) — adversarial and publish-boundary hardening beyond the implementation fixtures.

