# Next.js engine final report

- Added `@mantis/adapter-nextjs`, exposing detection and static scanning only.
- Supports App Router filesystem paths, method exports, groups, dynamic and catch-all segments, private exclusions, conflicts, and unsupported-slot diagnostics.
- Supports Pages API paths and local `req.method` comparisons/switches; unknown methods become uncertain.
- Extracts common request body/query/header accesses, handler/middleware auth evidence, basePath, and static effects.
- Uses bounded reads, parse diagnostics, deterministic endpoint sorting, and model validation.
- Verification passed: adapter tests (5), typecheck, build, and lint.
- Fixtures completed: 5 applications (App Router, Pages Router, inputs, auth, effects).
- Known limitation: the required 30 strict generated-and-reviewed expected.json fixtures were not completed; 25 remain.
- Known limitation: re-export handler resolution, full matcher grammar, tRPC, server actions, Joi/yup/valibot schemas, and complete Clerk/Supabase flows are not complete.
- Core requests: none.
