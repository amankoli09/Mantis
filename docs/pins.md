# Regression Pins: Turn Findings into Permanent Tests (M3-09)

When Mantis discovers a bug during runtime fuzzing or contract testing, the finding itself contains everything necessary to reproduce and guard the issue:
- The exact HTTP method, path, headers, query parameters, and payload that triggered the fault.
- The oracle invariant rule that was violated (e.g., `no-5xx-on-bad-input`, `auth-enforced`, `no-stack-trace-leak`).
- The AST provenance of the responsible handler in source code.

Instead of manually translating findings into external test scripts, **Regression Pins** freeze findings into permanent, replayable test cases stored directly in version control:

```bash
# Pin a finding from the latest test session
pnpm mantis pin b5c16d71ed97021a

# Replay all pins in CI to detect regressions
pnpm mantis test --pins --base-url http://127.0.0.1:3000
```

---

## Pin File Format (`.mantis/pins/<fingerprint>.json`)

Pins are saved as individual JSON files under `.mantis/pins/`, keyed by the finding's stable 16-character hexadecimal fingerprint (`computeFindingFingerprint`):

```json
{
  "version": 1,
  "fingerprint": "b5c16d71ed97021a",
  "endpointId": "GET /api/divide",
  "request": {
    "method": "GET",
    "path": "/api/divide",
    "headers": {
      "authorization": "Bearer {{AUTH_TOKEN}}"
    },
    "query": {
      "divisor": "0"
    }
  },
  "expectedBehavior": {
    "ruleId": "no-5xx-on-bad-input",
    "description": "must not return 5xx",
    "assertion": "status-not-5xx"
  },
  "originalEvidence": {
    "request": {
      "method": "GET",
      "path": "/api/divide?divisor=0",
      "headers": {
        "authorization": "Bearer {{AUTH_TOKEN}}"
      }
    },
    "response": {
      "status": 500,
      "bodySnippet": "{\"error\":\"Division by zero crash\"}"
    }
  },
  "source": {
    "file": "app.js",
    "line": 4
  },
  "lastKnownState": "failing"
}
```

### Determinism and Secret Protection
- **Byte-Stable**: All JSON keys and arrays are sorted recursively; newlines are strictly LF (`\n`). No volatile execution timestamps or random IDs are committed.
- **Strict Secret Redaction**: Authorization tokens, cookies, API keys, and sensitive fields (`password`, `secret`, `token`) are automatically sanitized and replaced with template references (e.g. `{{AUTH_TOKEN}}` or `{{SECRET_REFERENCE}}`). Real secrets are never stored in pin files.

---

## Lifecycle States

During `mantis test --pins`, each committed pin is evaluated against the current application AST and target server:

| State | Status Icon | Description | CI Impact |
| :--- | :---: | :--- | :---: |
| **`still-failing`** | 🟡 | The bug is still present; the replayed request continues to violate the assertion (e.g. 500 error). | Exit 0 (known issue) |
| **`fixed`** | 🟢 | The developer resolved the bug; the replayed request returns a valid response (e.g. 400 Bad Request instead of 500). Pin's `lastKnownState` transitions to `"fixed"`. | Exit 0 (clean fix) |
| **`regressed`** | 🔴 | A finding that was previously verified `"fixed"` has failed again! | **Exit 1 (build fails)** |
| **`changed`** | 🟣 | The endpoint was deleted or refactored out of the codebase. Mantis reports `"changed"` gracefully without crashing. | Exit 0 |
| **`skipped`** | ⚪ | Replay was skipped due to safety policies (e.g., write endpoint skipped without `--allow-write`). | Exit 0 |

---

## CLI Commands

### 1. Pin a Finding
```bash
# Pin a finding by fingerprint from latest session
pnpm mantis pin b5c16d71ed97021a

# Pin all findings from a specific recorded session
pnpm mantis pin --session .mantis/sessions/run-01.json --all
```

### 2. Replay Pins in CI
```bash
# Replay all committed pins against local test server
pnpm mantis test --pins --base-url http://127.0.0.1:3000

# Dry-run pin replay (evaluates AST and safety without sending network requests)
pnpm mantis test --pins --dry-run --base-url http://127.0.0.1:3000

# Permit replaying write mutation endpoints
pnpm mantis test --pins --base-url http://127.0.0.1:3000 --allow-write
```

### 3. List Committed Pins
```bash
# List all pins with their target endpoints and current states
pnpm mantis pin list

# Output pins in machine-readable JSON
pnpm mantis pin list --json
```

### 4. Prune Fixed Pins
```bash
# Remove pins that have been verified as fixed
pnpm mantis pin prune
```

### 5. Remove a Specific Pin
```bash
# Delete a pin by fingerprint
pnpm mantis pin remove b5c16d71ed97021a
```

---

## Safety Compliance

Pin replay strictly adheres to the Mantis safety model:
1. **Host Guard**: Pins only execute against local loopback interfaces (`127.0.0.1`, `localhost`, `::1`) unless `--allow-remote` is explicitly specified.
2. **Effect Guard**: Pinned requests targeting `write` mutation endpoints require `--allow-write`, and `destructive` endpoints require `--allow-destructive` and `--yes`.
