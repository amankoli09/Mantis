# Engine program

Baseline: `origin/main` at `573e40a` on 2026-11-22. Tier assessments below
are provisional: the requested oracle and other merge gates have not been verified.
Fixture counts and oracle results are NOT VERIFIED unless explicitly recorded.

| Engine | Tier | Branch | Status | Fixtures | Oracle | Startup median | Tarball | Known limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Express JS/TS | Supported | integration/all-engines | Static extraction and CLI integration | NOT VERIFIED | NOT VERIFIED | 128.84 ms baseline | 292.3 KB baseline | See adapter tests and known limitations |
| Fastify | Supported | integration/all-engines | Static extraction with conservative incomplete-discovery diagnostics | NOT VERIFIED | NOT VERIFIED | NOT VERIFIED | NOT VERIFIED | Runtime oracle and full extraction coverage remain |
| Hono, Koa, Next.js, NestJS | Supported | integration/all-engines | Static adapters integrated into CLI selection and scan/export/audit flows | NOT VERIFIED | NOT VERIFIED | NOT VERIFIED | NOT VERIFIED | Framework-specific edge cases remain documented in adapter tests |
| FastAPI, Flask | Supported | integration/all-engines | Static Python adapters integrated into CLI selection and scan/export/audit flows | NOT VERIFIED | NOT VERIFIED | NOT VERIFIED | NOT VERIFIED | Schema and advanced class/factory cases remain |
| Spring Boot, Go, Django/DRF | Not implemented | — | No adapter package exists yet | — | — | — | — | Requires new language/framework adapters |

## Decision log

- 2026-11-22: Created integration branch from current origin/main. The five
  Step 0 changes are already merged: #121, #108, #109, #110 and #111.
  No duplicate pull requests are needed. Existing uncommitted changes in the
  original checkout are preserved.
- Startup: the old executable eagerly imports the CLI command graph before parsing
  `--version`; the new package binary handles the exact version flags before a
  dynamic CLI import. The 128.84 ms baseline repeated at 115.13 ms, so the
  cause of the earlier rise is NOT VERIFIED; machine variation is plausible.
  The new binary measured 32.21 ms median over 20 runs, with a CI gate of
  130 ms. The package is 292.6 KB; the unused CJS binary is excluded.
- No API model, configuration, diagnostic, or dependency schema changes have
  been applied in this baseline.

## Blockers

- None established. The new oracle, architecture and engine gates remain to be
  implemented and verified; pending work is not classified as a blocker.

## Progress log

- 2026-11-22: Baseline `pnpm build:packages` passed. `pnpm pack:smoke` passed:
  `Tarball created: mantis-0.2.0-alpha.0.tgz (292.3 KB)` and
  `Size budget check passed (292.3 KB < 350 KB)`. Twenty `--version` runs
  measured a median of 128.84175000000005 ms, minimum 116.0205 ms, maximum
  186.21325 ms. These are machine-specific observations.
- 2026-11-22: Baseline `pnpm typecheck`, `pnpm lint` and `pnpm docs:check`
  passed. `pnpm test` reported `Test Files 103 passed (103)` and
  `Tests 987 passed (987)`. These are baseline checks, not engine oracle gates.
- 2026-11-22: Startup change: 104 test files and 988 tests passed; typecheck, lint, docs:check and pack:smoke passed. Version loader test confirms no CLI or engine module loads.
- 2026-11-22: Integration CI run 45042562274 failed before any job started.
  GitHub's check annotation says: "The job was not started because recent account
  payments have failed or your spending limit needs to be increased. Please check
  the 'Billing & plans' section in your settings". `gh run view --log-failed`
  returned `log not found: 137270032356`. Oracle CI gates remain NOT VERIFIED;
  changing source code cannot establish a green hosted run while jobs do not start.
- 2026-11-22: Owner changed the gate to local verification; hosted CI is no
  longer a merge requirement. Hardening and final packaging checks are deferred.
- 2026-11-22: Fastify work branch incorporates the imported-plugin change and
  adds a private Fastify 5.12.8 runtime route-table oracle with a mutation
  check. Its one synthetic app covers direct and imported routes, not the full
  engine specification. Source reads are capped at 1 MiB with a diagnostic.
  `pnpm build`, `pnpm typecheck`, `pnpm lint` and `pnpm test` passed: 107 test
  files, 1022 tests. Existing fixture and Fastify snapshot diffs were empty.
  Twenty version runs measured 38.264 ms median; npm pack dry-run measured
  307979 bytes and listed no oracle files. Full Fastify scope and its oracle
  coverage remain in progress; no engine tier or completion is claimed.
