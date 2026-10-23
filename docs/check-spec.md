# OpenAPI Specification Verification (`mantis check-spec`)

Many engineering teams maintain OpenAPI specifications that slowly drift out of sync with their actual implementation. Code routes are added without updating the spec, legacy paths remain in the spec after being deleted from code, HTTP methods disagree, or declared authentication schemes are omitted in code handlers.

`mantis check-spec` performs 100% static comparison between your OpenAPI 3.x specification and your actual Express codebase. It makes **zero network calls** and reads your code AST directly to uncover discrepancies.

---

## Quick Start

```bash
# Compare openapi.yaml against Express code in current directory
mantis check-spec openapi.yaml

# Compare JSON spec against an application directory
mantis check-spec spec/openapi.json ./backend

# Output GitHub-flavored Markdown for CI PR comments
mantis check-spec openapi.yaml --markdown

# Output machine-readable JSON
mantis check-spec openapi.yaml --json

# Fail CI only if errors are found
mantis check-spec openapi.yaml --fail-on error
```

---

## Discrepancy Rules

| Rule ID | Severity | Description |
| :--- | :---: | :--- |
| **`MT-S001`** | `warning` | **Undocumented in Spec**: Route is implemented in code but completely missing from OpenAPI paths. |
| **`MT-S002`** | `warning` | **Stale Spec Route**: Route is declared in OpenAPI spec but has no matching implementation in code. |
| **`MT-S003`** | `error` | **Method Mismatch**: Path exists in both code and spec, but HTTP methods disagree (e.g. `PUT` vs `PATCH`). |
| **`MT-S004`** | `warning` | **Unread Required Param**: OpenAPI marks a query, header, or body parameter as `required`, but handler never accesses it. |
| **`MT-S005`** | `warning` | **Undocumented Code Param**: Handler accesses a parameter (e.g., `req.query.param` or `req.body.field`) omitted from spec. |
| **`MT-S006`** | `error` | **Unauthenticated Route**: Spec declares `security` schemes (e.g., `bearerAuth`), but handler chain has no auth evidence. |

> [!NOTE]
> Routes with dynamic expressions (e.g. `app.get('/api/' + getPrefix())`) are classified as `uncertain` by Mantis. Uncertain routes are isolated in the report and **never falsely reported as missing (`MT-S001` or `MT-S002`)**.

---

## CLI Options

| Flag | Description | Default |
| :--- | :--- | :--- |
| `<specFile>` | Path to OpenAPI 3.x specification file (`.yaml`, `.yml`, or `.json`) | *Required* |
| `[path]` | Path to backend application root directory | `.` |
| `--json` | Output machine-readable SpecCheckResult JSON | `false` |
| `--markdown` | Output report formatted as GitHub-flavored Markdown | `false` |
| `--out <file>` | Write report output to a safe designated file path | `stdout` |
| `--fail-on <severity>` | Fail with exit code 1 if findings meet or exceed severity (`error`, `warning`, `info`) | Any finding |
| `--server-base-path <url>` | Override or specify OpenAPI server URL base path (e.g. `/api/v1`) | Extracted from `servers` |
| `--baseline <file>` | Custom baseline file path to filter accepted legacy findings | `.mantis/baseline.json` |
| `--no-baseline` | Bypass baseline filtering and report all discrepancies | `false` |

---

## Real Output Example

Running `mantis check-spec fixtures/check-spec/openapi.yaml fixtures/check-spec/app`:

```text
──────────────────────────────────────────────────────────────────────────────
 Mantis Spec Check: fixtures/check-spec/openapi.yaml
──────────────────────────────────────────────────────────────────────────────

Summary:
  Matched Endpoints:    3
  Discrepancies Found:  6
  Uncertain Routes:     1

Findings by Category:
  MT-S001    1
  MT-S002    1
  MT-S003    1
  MT-S004    1
  MT-S005    1
  MT-S006    1

Discrepancies:
  1. [MT-S001] WARNING GET /api/internal/debug
     Endpoint "GET /api/internal/debug" is implemented in code but not documented in OpenAPI spec
     Source: fixtures/check-spec/app/app.js:37
     Evidence: Route implemented in code but missing from OpenAPI paths

  2. [MT-S002] WARNING DELETE /api/legacy/cleanup
     Endpoint "DELETE /api/legacy/cleanup" is declared in OpenAPI spec but not implemented in code
     Source: fixtures/check-spec/openapi.yaml:46
     Evidence: Path declared in OpenAPI specification has no matching route in code

  3. [MT-S003] ERROR   PUT /api/users/:id
     Method mismatch on path "/api/users/:id": OpenAPI spec defines PUT, but code implements PATCH
     Source: fixtures/check-spec/app/app.js:23
     Evidence: Spec defines PUT while code implements PATCH

  4. [MT-S004] WARNING GET /api/items
     Parameter "filter" is required by OpenAPI spec on "GET /api/items", but is never read in code
     Source: fixtures/check-spec/app/app.js:15
     Evidence: Required parameter "filter" (query) not accessed in handler

  5. [MT-S005] WARNING GET /api/items
     Parameter "category" is read in code on "GET /api/items", but is not listed in OpenAPI spec
     Source: fixtures/check-spec/app/app.js:16
     Evidence: Parameter "category" read in code but omitted from OpenAPI spec

  6. [MT-S006] ERROR   POST /api/articles
     OpenAPI spec declares "POST /api/articles" as secured, but no authentication evidence was found in code
     Source: fixtures/check-spec/app/app.js:31
     Evidence: Spec declares security schemes [bearerAuth] but handler has no auth middleware

Uncertain Endpoints in Code (Excluded from missing/stale checks):
  • GET /api/dynamic/dynamic-path (fixtures/check-spec/app/app.js:47) [Reason: MT-R003]

──────────────────────────────────────────────────────────────────────────────
```

---

## Baseline Integration

To prevent CI from failing on existing legacy discrepancies:

```bash
# Accept current discrepancies into baseline
mantis baseline create

# Run spec check against baseline in CI (fails only on newly introduced drift)
mantis check-spec openapi.yaml
```

When run with a baseline, accepted discrepancies are suppressed, and terminal output reports:
```text
ℹ 6 discrepancy finding(s) suppressed by baseline (run with --no-baseline to report all).
```

---

## Exit Codes

- `0`: Clean check (no discrepancies, or none meeting the `--fail-on` threshold).
- `1`: Discrepancies detected between specification and codebase.
- `2`: Invalid argument, missing specification file, or no Express application detected.
- `3`: Unexpected internal analysis error.
