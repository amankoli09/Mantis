# ADR 0010: Baseline Fingerprints, Deterministic Serialization, and Config Suppressions

## Context

Running Mantis on a legacy codebase can surface dozens of pre-existing findings (such as unhandled 500 errors on invalid inputs, missing authentication on legacy endpoints, or information leaks). If running Mantis in CI breaks the build on day one, teams are forced to either block delivery or abandon the tool.

Static analysis and linting tools solve this problem with **baselines**: snapshotting today's known findings so that existing issues are accepted, and CI fails strictly on newly introduced regressions.

To make baselines reliable in active development:
1. **Fingerprints must not drift**: Line numbers shift whenever unrelated code, imports, or comments are added above a handler. Fingerprints that include line numbers quickly invalidate the baseline.
2. **Environment independence**: Absolute paths differ across contributor machines and CI runners (e.g. `/Users/alice/repo` vs `/home/runner/work/repo`). Fingerprints must be identical across machines.
3. **Moved handlers and renames must be predictable**: Moving a handler to another file or renaming a local variable should not invalidate its baseline status if the HTTP contract and behavior remain identical.
4. **Deterministic files**: Committing `.mantis/baseline.json` requires byte-for-byte identical output across two runs without random timestamp diffs.
5. **Stale entry awareness**: As developers fix legacy bugs, the baseline should report fixed findings and provide a clean pruning workflow (`mantis baseline prune`).
6. **Explicit suppressions**: Teams need a mechanism to deliberately suppress findings with mandatory audit reasons and optional expiration dates, as well as declaring intended-public endpoints.

## Decision

### 1. Stable Finding Fingerprint Function (`@mantis/core`)

A finding's identity is computed via `computeFindingFingerprint(finding: Finding)` as a SHA-256 hash (16 hexadecimal characters) of three canonical components:
```
fingerprint = sha256("${ruleId}::${endpointId}::${evidenceHash}").slice(0, 16)
```

- **`ruleId`**: The invariant rule that was violated (e.g., `auth-enforced`, `no-stack-trace-leak`, `no-5xx-on-bad-input`, `no-sensitive-fields`).
- **`endpointId`**: The HTTP contract identity (`${METHOD} ${path}`, e.g., `GET /api/users`).
- **`evidenceHash`**: A canonical SHA-256 hash of the normalized request and response excerpt:
  - Request: HTTP method (uppercase), normalized URL path (excluding domain/port/query), trimmed body, and semantic headers (`content-type`).
  - Response: status code, semantic headers, and normalized `bodySnippet`.
  - Body normalization: strips CRLF line endings, replaces stack trace line/column numbers (`:\d+:\d+` -> `:<line>:<col>`), and normalizes machine-specific path prefixes.

#### Renames and Moved Handlers Behavior:
- **Moved handler within a file or across files**: If a handler is moved from line 20 to line 85, or relocated from `routes/user.js` to `controllers/user.controller.js`, the `endpointId` (`GET /api/users`), `ruleId`, and evidence are unchanged. **The fingerprint is completely preserved.**
- **Handler function rename**: If `function handleUsers(req, res)` is renamed to `function getUsers(req, res)`, the HTTP endpoint contract and evidence are unchanged. **The fingerprint is completely preserved.**
- **Endpoint route rename**: If `/api/v1/users` is renamed to `/api/v2/users`, the HTTP contract changes. The old finding fingerprint becomes **stale** (reported as fixed/prunable), and the new route is tracked as a new finding.

### 2. Deterministic Baseline File (`.mantis/baseline.json`)

The baseline file stores accepted findings and scan diagnostics:
```json
{
  "version": 1,
  "findings": [
    {
      "endpointId": "POST /api/users",
      "fingerprint": "a9b8c7d6e5f41234",
      "message": "Server responded with 500 on invalid input",
      "ruleId": "no-5xx-on-bad-input"
    }
  ],
  "diagnostics": []
}
```

- **Deterministic serialization**: `serializeDeterministicBaseline` sorts all finding and diagnostic entries by fingerprint ascending, and recursively sorts all JSON object keys alphabetically.
- **Byte-identical across runs**: Execution timestamps and random IDs are omitted, guaranteeing byte-identical files across multiple runs on unchanged code.

### 3. CLI Baseline Workflow (`mantis baseline`)

- **`mantis baseline create [path]`**: Runs AST scanning and runtime testing against the target, builds fingerprints, and writes `.mantis/baseline.json`.
- **`mantis test [path]`**: Automatically reads `.mantis/baseline.json` (if present) and hides baselined findings. CI passes (exit code 0) if all findings are baselined. Fails (exit code 1) if new, unbaselined findings appear.
- **`--no-baseline` flag**: Overrides baseline filtering in `mantis test` and `mantis scan` to report all findings and diagnostics.
- **Stale reporting and pruning**: When a baselined finding is fixed and disappears from runtime tests, `mantis test` reports it as stale:
  `⚠ Stale baseline entries (1 fixed, remove from baseline). Run "mantis baseline prune" to update.`
- **`mantis baseline prune [path]`**: Runs verification and strips stale entries from `.mantis/baseline.json`.

### 4. Configuration Suppressions and Public Endpoints

In `mantis.config.json`:
```json
{
  "baseUrl": "http://127.0.0.1:3000",
  "suppressions": [
    {
      "rule": "no-5xx-on-bad-input",
      "endpoint": "POST /api/legacy-import",
      "reason": "Legacy XML parser throws on malformed input; migration planned in Q4",
      "expires": "2026-12-31"
    }
  ],
  "public": [
    {
      "endpoint": "GET /api/health",
      "reason": "Intentionally unauthenticated health check probe"
    }
  ]
}
```
- **Mandatory Reason**: Suppressions without a `reason` trigger an immediate configuration validation error.
- **Expiration Enforcement**: Suppressions with an `expires` date in the past fail loudly and prevent test execution until renewed or removed.
- **Public Endpoints**: Endpoints declared under `public` are recognized as intentionally unauthenticated, exempting them from `auth-enforced` finding reports.

## Consequences

- Teams can adopt Mantis on massive legacy codebases in a single command (`mantis baseline create`).
- CI pipelines reliably fail only on newly introduced regressions.
- Baseline files are deterministic and human-friendly in pull request diffs.
- Clear migration path from baseline acceptance to suppression management and eventual remediation.
