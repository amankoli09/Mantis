# Spring engine final report

- Added `@mantis/adapter-spring` using the shared Java WASM parser.
- Detection covers Spring web manifests and annotated Java source.
- MVC controller mappings, prefixes, common request inputs, effects, and basic security evidence are extracted.
- Added 37 independently scanned strict-golden fixtures; all pass.
- Generated goldens are created only by the scanner update mode and then enforced with `toStrictEqual`.
- Safety: bounded file reads, no target-code execution, malformed Java diagnostics, and Kotlin unsupported diagnostics.
- Deferred limitations: deep Java type resolution, composed/inherited mappings, Data REST/Actuator/WebFlux functional routes, legacy security, and property placeholders.
- Validation run: `pnpm --filter @mantis/adapter-spring test` and `typecheck` pass.
