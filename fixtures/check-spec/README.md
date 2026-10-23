# Check-Spec Fixture (`fixtures/check-spec`)

This fixture verifies that `mantis check-spec` accurately identifies all six specification-vs-code discrepancies between an OpenAPI 3.x document and an Express codebase:

1. **`MT-S001`**: Route implemented in code (`GET /api/internal/debug`), but missing from spec (undocumented).
2. **`MT-S002`**: Route declared in spec (`DELETE /api/legacy/cleanup`), but missing from code (stale / dead).
3. **`MT-S003`**: Method mismatch on path `/api/users/:id` (spec defines `PUT`, code implements `PATCH`).
4. **`MT-S004`**: Parameter `filter` required by spec on `GET /api/items` is never read in code.
5. **`MT-S005`**: Parameter `category` read in code on `GET /api/items` is not listed in spec.
6. **`MT-S006`**: Spec declares `POST /api/articles` as secured with `bearerAuth`, but no auth evidence exists in code.
7. **Uncertain routes**: `GET /api/dynamic/<getSegment()>` is recognized as uncertain and reported separately, never falsely reported as missing from the spec.
