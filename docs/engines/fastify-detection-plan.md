# E2-02 design — package scaffold, detection and lazy loading

Proposed implementation for #94, separate from the disposable spike.

1. Base branch `feat/fastify-detection` on main including merged catalogue PR #105.
2. Add private workspace package `@mantis/adapter-fastify`, implementing the shared interface.
3. Use Node built-ins and existing workspace tooling; introduce no new third-party dependency.
4. Keep framework detection lightweight and separate from framework scanner loading.
5. Inspect dependency manifests and bounded entry-source import evidence without executing code.
6. Detect Express-only, Fastify-only, mixed and unsupported projects explicitly.
7. Fail mixed detection with evidence and guidance to select a framework-specific subfolder; add no selector/config field.
8. Test app subfolders independently rather than inheriting a monorepo root's framework choice.
9. Select Fastify through dynamic import only after detection, preserving Express behavior.
10. Route CLI scan and TUI framework selection through a common loader.
11. Give Fastify projects an explicit scaffold-stage message until extraction issue #95; do not report an empty scan as complete.
12. Derive help, init status output and TUI stack labels from detected framework without changing config content.
13. Review remaining scanner call sites for consistent selection and explicitly list deferred integration.
14. Write detection and lazy-load tests first, including built CLI checks and import sentinels.
15. Measure main and branch `--version` with 20 runs each; compare medians within 3 ms.
16. Measure tarball before/after; preserve the 350 KB package budget.
17. Run build, typecheck, lint, regressions and pack smoke; inspect the diff for untouched goldens and schemas.
18. Commit and push small verified changes; keep work unmerged until the start-gate decision is explicit.

Start-gate clarification pending: issue #93 still records no completed three-tester
evidence. Owner has chosen Fastify and approved the catalogue. Proceeding with
implementation before Gate A needs an explicit scope adjustment; no adjustment
has been assumed. Schema/config/report/session/diagnostic changes remain outside
this design and need their own exact diff and approval.
