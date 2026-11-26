# NestJS engine final report

- Completed source-only NestJS route extraction, prefixes, decorated inputs, guard evidence, static module registration, mutation effects, detection, and diagnostics.
- Added 30 strict fixture checks with scanner-generated goldens, including routes, verbs, constants, dynamic declarations, inputs, guards, module registration, malformed source, and detection.
- Effects remain conservative: source mutation calls supply evidence; an HTTP verb alone does not claim a mutation.
- Validation passed: `pnpm --filter @mantis/adapter-nestjs test`, `typecheck`, `lint`, and `build`.
- Local commits: `e3d2a30`, `7b69ab1`, `0da5ce7`, `2d40412`, and `4d4f7fb`.
- Excluded as requested: real-framework oracle and hardening.
- Limitation: `~/mantis-loop/nestjs-spec.md` was a 93-byte shell command rather than the promised full spec; the existing NestJS charter was used for the checklist scope.
