# Go engine final report

- Added `@mantis/adapter-go` and wired it into CLI framework selection.
- Added shared parser-wasm foundation with the Go grammar.
- Detects Go modules/source projects while skipping `vendor/` and `*_test.go`.
- Extracts baseline net/http, Gin, chi, and Echo route patterns and prefixes.
- Infers direct path/query/header/JSON-body inputs, wrapper auth, and handler effects.
- Added 34 scanner-generated strict fixture goldens and detection coverage.
- Verified: `pnpm --filter @mantis/adapter-go test` and typecheck pass.
- Deferred limitations: recursive DTO resolution, group middleware ordering, and parser diagnostics.
- Real-framework oracle and hardening were intentionally deferred per charter.
- CLI typecheck remains blocked by unrelated unbuilt workspace adapter/runner declarations.
