# ADR 0011: Regression Pins Format, Lifecycle States, and Deterministic Replay

## Context

In request clients and manual test workflows, developers who discover a bug must manually craft a standalone test case, write assertions, and maintain external scripts to prevent the bug from returning.

In Mantis, every finding discovered during runtime testing is already a structured, evidence-backed entity:
- The exact HTTP request that provoked the fault (method, path, headers, query, and payload).
- The oracle invariant rule that was violated (e.g. `no-5xx-on-bad-input`, `auth-enforced`, `no-stack-trace-leak`).
- The AST provenance of the responsible route handler (file path and line number).

By pinning a finding once (`mantis pin <finding-id>`), Mantis converts that finding into a permanent, replayable regression test committed to Git (`.mantis/pins/<fingerprint>.json`). In CI, `mantis test --pins` replays all pins to ensure previously fixed bugs never silently regress.

---

## Decision

### 1. Pin File Format (`.mantis/pins/<fingerprint>.json`)

Pins are stored as individual JSON files under `.mantis/pins/`, keyed by the finding's stable 16-character hexadecimal fingerprint (`computeFindingFingerprint` from ADR 0010):

```json
{
  "version": 1,
  "fingerprint": "3c8f12a9e4b706d1",
  "endpointId": "POST /api/items",
  "request": {
    "method": "POST",
    "path": "/api/items",
    "headers": {
      "content-type": "application/json",
      "authorization": "Bearer {{AUTH_TOKEN}}"
    },
    "query": {},
    "body": {
      "quantity": -5
    }
  },
  "expectedBehavior": {
    "ruleId": "no-5xx-on-bad-input",
    "description": "must not return 5xx",
    "assertion": "status-not-5xx"
  },
  "originalEvidence": {
    "request": {
      "method": "POST",
      "url": "http://127.0.0.1:3000/api/items",
      "headers": { "content-type": "application/json" }
    },
    "response": {
      "status": 500,
      "headers": { "content-type": "application/json" },
      "bodySnippet": "{\"error\":\"Internal Server Error\"}"
    }
  },
  "source": {
    "file": "src/routes/items.js",
    "line": 42
  },
  "lastKnownState": "failing"
}
```

### 2. Secret Redaction & Token References

Pins committed to version control must **never** contain real credentials, API tokens, session cookies, or secrets:
- Any `Authorization` header is replaced with reference syntax: `Bearer {{AUTH_TOKEN}}` or `{{AUTH_HEADER}}`.
- Any custom auth header or cookie matching known secret patterns or canary tokens is redacted to `{{SECRET_REFERENCE}}`.
- Request bodies are inspected for known sensitive fields (`password`, `secret`, `token`, `private_key`) and sanitized.

### 3. Byte-Stability & Determinism

- Object keys are recursively sorted alphabetically when saving pins.
- Arrays are serialized in stable order.
- Newlines are strictly normalized to LF (`\n`).
- Non-deterministic fields such as wall-clock timestamps or random UUIDs are omitted from the committed pin representation, ensuring identical byte outputs across repeated pin commands on the same finding.

### 4. Lifecycle States & Replay Transitions

When `mantis test --pins` (or `mantis pin replay`) executes against an endpoint:

```mermaid
stateDiagram-v2
    [*] --> still_failing: Pin Created
    still_failing --> fixed: Replay passes assertion
    still_failing --> still_failing: Bug still present
    fixed --> regressed: Replay fails assertion!
    fixed --> fixed: Fix remains intact
    still_failing --> changed: Endpoint removed / changed shape
    fixed --> changed: Endpoint removed / changed shape
    regressed --> fixed: Bug fixed again
```

1. **`still-failing`**:
   - The bug is still present; replaying the request produces the assertion failure (e.g. 500 Internal Server Error).
2. **`fixed`**:
   - The developer fixed the bug; replaying the request satisfies the expected behavior (e.g. returns 400 Bad Request or 200 OK cleanly). The CLI suggests unpinning (`mantis pin prune` or `mantis pin remove <id>`).
   - The pin's `lastKnownState` transitions to `"fixed"`.
3. **`regressed`**:
   - The pin was previously in `"fixed"` state (or CI regression enforcement is active), but the bug has returned (replayed request failed the expected behavior).
   - In CI, `regressed` causes `mantis test --pins` to exit with code 1.
4. **`changed`**:
   - The endpoint no longer exists in the analyzed codebase AST (e.g., endpoint route deleted, method removed, or major refactor).
   - Mantis reports `"changed"` gracefully rather than crashing.

### 5. Safety Compliance

Pins execute using the Mantis Runner and obey all safety invariants:
- **Effect Guard**:
  - If a pinned endpoint has a `write` effect (`POST`, `PUT`, `PATCH`), it is **skipped** during replay unless `--allow-write` is provided.
  - If a pinned endpoint has a `destructive` effect (`DELETE`), it is **skipped** during replay unless `--allow-destructive` and `--yes` are provided.
- **Host Guard**:
  - Pinned requests can only target loopback addresses (`127.0.0.1`, `localhost`, `::1`) unless `--allow-remote` is explicitly provided.

### 6. CLI Commands

- `mantis pin <finding-id>`: Create a new regression pin from a finding ID / fingerprint found in the latest test session or specified session/report file.
- `mantis pin list`: List all active pins, their target endpoints, expected behavior, and current states.
- `mantis pin prune`: Remove pins that are verified `"fixed"`.
- `mantis pin remove <pin-id>`: Remove a specific pin file.
- `mantis test --pins`: Replay committed pins against the target server, record a session, and report regressions.
