# Mantis engineering handoff

## Launch verification update

The scoped package is now `@amankoli09/mantis`, with the `mantis` executable. The release workflow, action package resolution, quick start and flaky interactive test were corrected. The semver advisory was patched.

Local verification passed: full build, lint, typecheck, 1,434 tests across 144 files, documentation, branding, secret checks, startup budget, production dependency audit and isolated package smoke tests across all 11 frameworks. The smoke test also passed publint and Are the Types Wrong.

Before release, confirm npm scope ownership and configure the protected production environment and credentials. Run the supported Node 20/22/24 CI matrix and release dry-run. No package has been published. The original audit below records the earlier findings and recommendations.


## Scope and verdict

Reviewed the repository at 91eaaaa, including the CLI, adapters, runner, release workflows, docs and benchmark records. The UI is finalized for this handoff. The next milestone should be a reproducible, safely distributable alpha with demonstrated extraction quality.

This is a source review with limited local execution. The current local dependency installation is incomplete. The package build failed because parser-wasm's tree-sitter-wasms dependency was missing. An initial test run produced module-resolution failures and server timeouts and was interrupted. These results do not establish that a clean CI installation fails. Re-run the full gates after a clean frozen install.

## P0 — Before publishing

### 1. Make a clean checkout reproducible
- Owner area: workspace tooling and CI.
- Root package.json and ci.yml pin pnpm 12.15.0, but release.yml pins 11.24.0. Align all workflows with the root package manager and verify the version actually installs on supported Node versions.
- Build from an empty dependency cache with frozen lockfile. Ensure parser-wasm grammar files and runtime WASM are available and copied into the CLI tarball on all supported platforms.
- Acceptance: clean Ubuntu and macOS jobs install, build, typecheck, test and run pack:smoke without pre-existing dist directories. Record versions and failures.
- Local evidence: packages/parser-wasm build could not find node_modules/tree-sitter-wasms/out/*.wasm. Check clean installation before attributing this to repository code.

### 2. Harden release and package identity
- Owner area: .github/workflows/release.yml, packages/cli/package.json, packages/cli/tsup.config.ts, scripts/pack-smoke.js.
- The workflow exposes a dry_run input but always executes npm publish --dry-run. Decide whether this is deliberately dry-run only; make the input and instructions accurate. A real publish path needs explicit approval, protected environment, provenance and scoped credentials.
- Confirm ownership/availability of the intended npm name before publishing. The project already warns alpha testers about an unrelated package named mantis. If unavailable, select an owned scoped name and update examples, bin mapping, action and docs consistently.
- Acceptance: install the packed artifact into a clean external project; run --version, --help, scan, dry-run and representative adapter scans, including Python/Java/Go WASM loading. Check ESM/CJS exports, executable shebang, tarball contents, size and no workspace-only dependencies.
- Verify actual Node 20/22/24 support in CI. This local review used Node 26, outside the CI matrix.

### 3. Prove runtime safety under adversarial conditions
- Owner area: packages/runner/src/{safety,http-client,runner,server-manager}.ts and runner tests.
- Existing protections include loopback defaults, DNS connection guards, limits and redaction. Preserve them. A statically classified read route can still mutate state.
- Add end-to-end tests for redirects, DNS changes, mixed IPv4/IPv6 answers, timeout/cancellation, response-size caps, credential redaction in URLs/bodies/errors, and child-process cleanup on failure.
- Review output path handling for symlink escape and explicitly permitted absolute paths. resolveSafeOutputPath currently checks lexical traversal and accepts absolute paths. Specify intended trust boundary before changing behavior.
- Acceptance: default mode cannot contact non-loopback destinations, secrets never appear in persisted test artifacts, bounded requests terminate, and unsafe actions require explicit opt-in. Document limitations and test exceptions.

## P1 — Product quality and release confidence

### 4. Measure extraction quality per framework
- Owner area: packages/adapter-*/tests, benchmarks/, docs/benchmarks-ts.md.
- Existing real-world reports show failures on dynamic patterns. Older Express benchmark reports 75.8% precision and 77.0% recall overall; the TypeScript development set reports 91.5% for both. These are development sets, not independent guarantees.
- Add independently labeled held-out repositories and report per-framework precision, recall, uncertainty and unsupported patterns. Review aggregate metric calculations and pin revisions.
- Prioritize documented misses: destructured Express app parameters, runtime-generated paths, dynamic router registration. Keep unknown paths uncertain and never execute target code.
- Acceptance: reproducible benchmark command, reviewed truth data, regression thresholds and no silent guessed routes.

### 5. Close framework coverage gaps deliberately
- Owner area: packages/adapter-{django,fastapi,flask,spring,go,nestjs,nextjs,fastify}/ and docs/engines/.
- Django report explicitly lists missing DRF routers, serializer/model expansion, global permission settings and full grammar diagnostics. Other adapters need their own support matrices verified against source and fixtures.
- Start with high-use frameworks based on alpha feedback. Add focused real-pattern fixtures for mounts, inherited routes, auth, validation and unresolved dynamic constructs.
- Acceptance: each supported feature has positive, negative and uncertain cases, source provenance and strict golden comparisons. Never claim full framework coverage from detection alone.

### 6. Validate finding usefulness and runtime behavior
- Owner area: packages/core/src/{oracles,planner,analysis}, packages/runner, docs/false-positive-review.md.
- Build a labeled corpus of benign and planted-bug cases. Track false positives by rule and confidence, and separate skipped/unknown from passed tests.
- Verify auth tests using configured identities, mutation permissions and missing credentials. Keep destructive tests disabled by default.
- Acceptance: deterministic reports, clear evidence for each finding, documented false-positive rates and regression tests for fixed issues.

### 7. Fix GitHub Action distribution and reliability
- Owner area: action.yml, packages/cli/src/commands/action-report.ts, CI integration tests.
- The action defaults to version 0.1.0 and prefers any mantis executable on PATH before its pinned version. This can run an unintended binary. Review the fallback to npx and use explicit version resolution.
- Test PRs from forks, missing base refs/shallow clones, absent comment permissions, failed runtime tests and cleanup on failure. Current shell uses set -e and cleanup is only on the normal path.
- Acceptance: reproducible CLI version, nonzero errors preserved, actionable summaries, no token leakage and no privileged commenting on untrusted fork code.

### 8. Stabilize CI and developer experience
- Owner area: .github/workflows/ci.yml, root scripts, vitest.config.ts, CONTRIBUTING.md.
- Document build-before-test requirements for packages exporting dist files. Local tests without built packages produced unresolved modules. Separate unit tests from integration tests requiring builds or loopback sockets.
- CI currently runs full builds on six OS/Node combinations. Measure duration before splitting fast checks from release/compatibility jobs.
- Acceptance: documented clean setup, deterministic tests with reliable teardown, clear failure messages and a single repeatable verification command.

### 9. Synchronize docs with actual capabilities
- Owner area: README.md, docs/STATUS.md, docs/site, scripts/build-docs.js, scripts/check-docs.js.
- STATUS is dated and still lists completed steps as remaining. Reconcile framework claims, release instructions, CLI flags and npm naming with actual implementation. Distinguish static evidence from runtime verification.
- Acceptance: generated docs and reference freshness checks pass after build; quick start works against the packed alpha; limitations and safety warnings are visible.

## P2 — After alpha feedback

### 10. Performance and scale
- Measure cold startup, scan time, memory and output size on small and large repos. Existing check:startup budget is 130 ms; record hardware and variance.
- Profile parsing and repeated filesystem traversal before introducing caching. If caching is added, invalidate on source/config/version changes and test stale results.
- Acceptance: published reproducible budgets and no accuracy or safety regression.

### 11. Onboarding and feedback
- Run the 15-minute plan in docs/alpha-testers.md with consenting testers on disposable projects. Collect anonymized failure cases with permission.
- Improve actionable diagnostics and CLI output based on observed confusion. Keep the default workflow short.
- Acceptance: at least one independently installed alpha test and a tracked list of reproducible issues.

### 12. Website polish
- Owner area: frontend/src/app, frontend/src/components/SmoothScroll.tsx.
- Keep finalized design. Check keyboard navigation, reduced motion, mobile accordion, touch scrolling and performance on lower-end devices. Verify docs navigation and copy commands.
- Acceptance: production build passes and core navigation works with keyboard and reduced motion.

## Suggested assignment order

1. Tooling owner completes P0 clean build and packaging.
2. Safety owner completes runtime boundary tests and reviews output paths.
3. Release owner verifies package identity and dry-run workflow.
4. Adapter owner establishes held-out benchmarks and fixes highest-impact misses.
5. CLI/CI owner hardens the Action and documents repeatable checks.
6. Docs owner reconciles the public guide after behavior is verified.

## Release gate checklist

- [ ] Clean frozen install and complete package/frontend build
- [ ] Lint, typecheck and full tests pass on supported matrix
- [ ] Secret and branding checks pass
- [ ] Documentation freshness and quick-start checks pass
- [ ] Pack smoke and external installation pass
- [ ] Safety regression suite passes
- [ ] Benchmark results and known limitations reviewed
- [ ] Package name ownership, version, changelog and release approval verified

No publication or code fixes are implied by this audit. Each item should be implemented on a reviewed branch with tests and a short evidence summary.
