# Engine program

Baseline: `origin/main` at `573e40a` on 2026-11-22. Tier assessments below
are provisional: the requested oracle and other merge gates have not been verified.
Fixture counts and oracle results are NOT VERIFIED unless explicitly recorded.

| Engine        | Tier         | Branch                  | Status                                               | Fixtures                      | Oracle                                                | Startup median     | Tarball           | Known limitations                                        |
| ------------- | ------------ | ----------------------- | ---------------------------------------------------- | ----------------------------- | ----------------------------------------------------- | ------------------ | ----------------- | -------------------------------------------------------- |
| Express JS/TS | Existing     | integration/all-engines | Existing implementation; new tier gates not verified | NOT VERIFIED                  | NOT VERIFIED                                          | 128.84 ms baseline | 292.3 KB baseline | See README limitations                                   |
| Fastify       | In progress  | engines/fastify         | Direct, local and imported plugin work; incomplete   | 16 snapshot cases; more tests | One synthetic app passed locally; coverage incomplete | 38.26 ms           | 300.8 KB          | Hooks, schemas, broader scope and oracle coverage remain |
| Hono          | Not assessed | —                       | Planned                                              | NOT VERIFIED                  | NOT VERIFIED                                          | NOT VERIFIED       | NOT VERIFIED      | [Charter](engines/hono.md)                               |
| Koa           | Not assessed | —                       | Planned                                              | NOT VERIFIED                  | NOT VERIFIED                                          | NOT VERIFIED       | NOT VERIFIED      | [Charter](engines/koa.md)                                |
| Next.js       | Not assessed | —                       | Planned                                              | NOT VERIFIED                  | NOT VERIFIED                                          | NOT VERIFIED       | NOT VERIFIED      | [Charter](engines/nextjs.md)                             |
| NestJS        | Not assessed | —                       | Planned                                              | NOT VERIFIED                  | NOT VERIFIED                                          | NOT VERIFIED       | NOT VERIFIED      | [Charter](engines/nestjs.md)                             |
| FastAPI       | Not assessed | —                       | Planned                                              | NOT VERIFIED                  | NOT VERIFIED                                          | NOT VERIFIED       | NOT VERIFIED      | [Charter](engines/fastapi.md)                            |
| Flask         | Not assessed | —                       | Planned                                              | NOT VERIFIED                  | NOT VERIFIED                                          | NOT VERIFIED       | NOT VERIFIED      | [Charter](engines/flask.md)                              |
| Spring Boot   | Not assessed | —                       | Planned                                              | NOT VERIFIED                  | NOT VERIFIED                                          | NOT VERIFIED       | NOT VERIFIED      | [Charter](engines/spring-boot.md)                        |
| Go            | Not assessed | —                       | Planned                                              | NOT VERIFIED                  | NOT VERIFIED                                          | NOT VERIFIED       | NOT VERIFIED      | [Charter](engines/go.md)                                 |
| Django / DRF  | Not assessed | —                       | Planned; last in order                               | NOT VERIFIED                  | NOT VERIFIED                                          | NOT VERIFIED       | NOT VERIFIED      | [Charter](engines/django-drf.md)                         |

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
  changing source code cannot establish a green hosted run while jobs do not start. The owner subsequently replaced this with local gates.

- 2026-11-22: Added [engine charter index](engines/README.md) and individual
  plans for the remaining frameworks. These are documentation, not an engine
  implementation, installed-version verification or a tier promotion.
