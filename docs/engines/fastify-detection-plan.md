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

Owner's repeated instruction on 2026-11-11 to assign and solve the engine issues
is treated as authorization for unmerged implementation work. Gate A remains
NOT VERIFIED and is not waived for merge/release. Schema/config/report/session/
diagnostic changes remain outside this design and need their own exact diff and
approval.

## Implementation and limits

The CLI now detects dependency/devDependency declarations and static imports or
requires in bounded conventional entries and package main/module entries. Entry
paths resolve inside the selected root, binary files and files above 1 MiB are
skipped, and source is parsed rather than executed. Declaration-level `import type`
is ignored; mixed type-only specifier imports remain NOT VERIFIED. Express's original source-walk fallback
is retained when no conventional entry was parsed. It retains its pre-existing
text-matching limitations; arbitrary Fastify entry discovery is not claimed.

Only scan, interactive entry, TUI loading and init status output use the selector
in this issue. Test/audit/export/check-spec/diff/bundle/baseline commands still
use Express-specific paths and must be integrated before Fastify is advertised
as a complete engine. The new adapter's raw detect API is manifest-based; the
CLI provides source-entry detection. No new third-party library is introduced.

The new package is a scaffold: selected Fastify scans exit 2 with a clear
extraction-not-implemented message. The TUI shows Fastify and the scan error.
It never labels an empty model as a completed Fastify scan. Route extraction,
hooks, schemas, auth evidence and live Fastify runs belong to later issues.

## Measurements

Build, typecheck and lint passed. Built-CLI import-sentinel tests prove that ESM
Express scans and --version do not evaluate the Fastify chunk; a Fastify scan
does. CJS import instrumentation and a human-operated TUI check are NOT VERIFIED.

Sequential startup batches, 20 runs each, measured with scripts/measure-startup.mjs:
main median 117.5068755 ms; branch median 120.2344585 ms; delta +2.727583 ms.
This single machine measurement meets the 3 ms bound; it is not a cross-machine guarantee.
The unchanged main CLI used for comparison is the main catalogue worktree build.

Pack smoke passed: baseline 277.8 KB, branch 281.0 KB, 16 package entries and zero
forbidden files. The package stays below 350 KB. Generated CLI references were
updated after the first full regression run caught documentation drift.

Final regression output (`pnpm exec vitest run --maxWorkers=2`):

```text
Test Files  97 passed (97)
     Tests  918 passed (918)
  Duration  13.29s
```
