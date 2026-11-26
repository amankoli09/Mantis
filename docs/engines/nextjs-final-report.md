# Next.js engine final report

- Implemented `@mantis/adapter-nextjs` as a static-only adapter with conservative detection.
- App Router and Pages API filesystem discovery, method extraction, local handler re-exports, wrappers, dynamic segments, groups, private folders, base paths, and conflict diagnostics are covered.
- Inputs include bodies, query strings, headers, cookies, and filesystem path parameters; Pages handler maps and `bodyParser: false` are recognised.
- Middleware/proxy evidence and common handler auth/effect signals are attached per endpoint.
- 30 strict generated fixture goldens plus 9 focused tests pass (40 tests total).
- Verification passed: package build, package typecheck, and package tests.
- Known limitations: full validation-schema extraction, dynamic config/i18n expansion, complex matcher/Clerk/Supabase scoping, and tRPC procedure analysis; these remain conservative or uncertain.
- No core requests were needed. Oracle and hardening work were intentionally deferred.
