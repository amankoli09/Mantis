# Launch verification

The local full test suite passed 1,434 tests across 144 files. The production build, lint, typecheck, documentation checks, packaging smoke test and production dependency audit passed in the preceding verification run.

The built CLI was also scanned against the public pinned Express benchmark checkouts. The RealWorld project returned 20 routes and one unresolved middleware diagnostic. Its dry run produced 44 test cases.

The benchmark results include 100% route recall on several projects, 80% on Bulletproof, and 0% exact-match recall on node-express-boilerplate. The TypeScript generator repository root is a generator rather than an application. Scan its lib/template directory to inspect the generated app template. That scan returns six routes, including four unresolved dynamic paths. These require further static inference before exact route coverage can be claimed.

The external benchmark scans did not execute the target applications or verify their live HTTP behavior. Runner integration tests exercise local HTTP servers. Production npm scope ownership and release approval remain required.
