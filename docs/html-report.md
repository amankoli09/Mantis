# Self-Contained HTML Report (M3-08)

Mantis produces rich, interactive, completely self-contained single-file HTML reports via `mantis test --html`, `mantis report --html`, and `mantis diff --html`.

These reports are designed to be shared across engineering, security, and QA teams, attached as CI artifacts, or archived alongside releases without requiring web servers, CDN access, or internet connectivity.

---

## Key Guarantees & Architecture

### 1. Zero External Network Requests
- **Completely Offline**: The output HTML file embeds all CSS styles, SVGs, and client scripts inline.
- **Strict Content Security Policy (CSP)**:
  ```html
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; connect-src 'none';">
  ```
- Any attempt to reach out to remote CDNs, telemetry services, or fonts is rejected at the browser engine level by `default-src 'none'` and `connect-src 'none'`.

### 2. XSS Immune & Safe Encoding
- All dynamically rendered user inputs, route paths, error messages, and finding titles are sanitized with HTML entity encoding (`escapeHtml`).
- Raw report data embedded in `<script id="mantis-report-data" type="application/json">` escapes closing `</script>` tags and CDATA sequences (`safeJsonForHtml`).
- Zero reliance on `eval()`, `new Function()`, or inline event attributes (`onclick=`, `onerror=`). All interactive behaviors are wired programmatically using `addEventListener`.

### 3. Light & Dark Themes with High-Contrast Support
- Automatically detects the user's operating system preference (`prefers-color-scheme: dark`).
- Provides a manual theme toggle button in the header (persists to `localStorage` when available).
- Meets WCAG 2.1 AA / AAA standards for text contrast ratios across all badges, code blocks, and table cells.

### 4. Interactive Filtering & Search
- Real-time client-side search across HTTP method, endpoint route, file origin, finding title, and rule ID.
- Quick filter pills:
  - **HTTP Method**: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`
  - **Confidence**: `high`, `medium`, `low`
  - **Effect / Safety**: `read-only`, `write`, `destructive`
  - **Status**: `all`, `with-findings`, `clean`
- Dynamic counter displays `Showing X of Y endpoints` and active filter tags.

### 5. Evidence & Provenance Inspector
- Click any endpoint or finding row to expand its details panel:
  - **Source Provenance**: Exact file path, line number, router mount hierarchy, and inferred parameter schemas.
  - **Redacted HTTP Exchange**: Exact method, URL, headers, and request payload sent; HTTP status code, timing, and response body received.
  - **Strict Secret Redaction**: Sensitive authorization tokens, cookies, API keys, and injected canary secrets are scrubbed before serialization.

### 6. Diff View Support (`mantis diff --html`)
- Visualizes regression or drift between two test runs or API models.
- Highlights:
  - Added or removed endpoints
  - Schema / parameter drift
  - Newly introduced findings (regressions) vs. resolved findings

---

## CLI Usage

### Generate Report during Test Run
```bash
# Execute tests against local server and save interactive HTML report
pnpm mantis test ./fixtures/simple \
  --base-url http://127.0.0.1:3000 \
  --html --out test-report.html
```

### Re-render from a Recorded Session or JSON Report
```bash
# Replay pure oracles on recorded session and output HTML
pnpm mantis report .mantis/sessions/latest.json --html --out session-report.html

# Convert an existing report.json into HTML without running tests
pnpm mantis report report.json --html --out report.html
```

### Visual Diff Between Two Test Runs
```bash
# Compare baseline and current test reports
pnpm mantis diff baseline-report.json current-report.html --html --out diff-report.html
```

---

## File Size Budget

To ensure reports can be easily opened in browsers, emailed, or stored in CI systems, Mantis enforces an automated file size budget:
- **Typical 50-endpoint report**: ~100 KB
- **Large 500-endpoint report**: ~1.5 MB (budget limit: `< 2048 KB`)
