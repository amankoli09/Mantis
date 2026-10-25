# Mantis Alpha Tester Kit & Feedback Guide

Welcome to the **Mantis Alpha Tester Kit**! This guide is designed to help alpha testers evaluate Mantis on their Express backends in **under 15 minutes**, report any discrepancies or issues, and provide direct feedback.

---

## 🔒 Privacy & Telemetry Commitment

> [!IMPORTANT]
> **Mantis collects zero telemetry and sends no data over the network.**
>
> All scans and tests execute 100% locally on your machine. No analytics, tracking tokens, or source code snippets are ever transmitted or uploaded automatically.

---

## ⏱️ 15-Minute Alpha Test Plan

You can complete this test on any Node.js + Express backend codebase.

### Step 1: Scan Your Application (3 minutes)

From your Express project root, run:

```bash
npx mantis scan . --verbose
```

- **What to look for**:
  - Does Mantis detect all of your expected Express routes and router mounts?
  - Are path parameters (`:id`) and query parameters accurately inferred?
  - Are route effects (`read`, `write`, `destructive`) classified reasonably?
  - Check any reported `MT-` diagnostics (e.g., `MT-R002` unresolved mount or `MT-R003` dynamic path).

---

### Step 2: Generate an OpenAPI Spec (2 minutes)

Export your scanned backend directly to OpenAPI 3.0:

```bash
npx mantis scan . --openapi --out openapi.json
```

- **What to look for**:
  - Open `openapi.json` in Swagger Editor or your favorite API client.
  - Check whether parameter schemas, auth requirements, and paths match your expectations.

---

### Step 3: Dry-Run Safe Test Plan (5 minutes)

Evaluate what test mutations Mantis plans without sending any HTTP requests:

```bash
npx mantis test . --dry-run --base-url http://127.0.0.1:3000
```

- **What to look for**:
  - Does the test plan generate valid boundary, type-mutation, and auth test cases?
  - Notice that by default, Mantis only exercises `read` endpoints in safe mode.

---

### Step 4: Run Safe Contract Tests (Optional, 5 minutes)

If you have a local development or staging instance of your API running locally (e.g. `http://127.0.0.1:3000`):

```bash
npx mantis test . --base-url http://127.0.0.1:3000
```

- **What to look for**:
  - Did any unexpected 500 errors or unhandled exceptions surface?
  - Did Mantis catch any stack trace leaks (`MT-002`) or unhandled missing body fields (`MT-001`)?

---

## 📦 How to Report Issues with `mantis bundle`

When reporting a bug, false positive, or missed route, please generate a sanitized debug bundle:

```bash
npx mantis bundle .
```

### What `mantis bundle` Does:
1. **Zero Source Code**: Never collects application source code, handler logic, or file contents.
2. **Strict Redaction**: Automatically redacts API keys, bearer tokens, cookies, passwords, and custom auth headers.
3. **Local Paths Sanitized**: Replaces absolute user paths (`/Users/...`, `/home/...`) with relative workspace locations.
4. **Interactive Preview**: Previews both Markdown and JSON summaries and asks for confirmation before writing anything.
5. **No Network**: Does not upload or transmit anything over the network.
6. **Anonymization Option**:
   ```bash
   npx mantis bundle . --anonymize
   ```
   Replaces all proprietary endpoint paths with `/seg1/seg2/:seg3` and field names with `field1`, `field2`.

Two files will be generated under `.mantis/` (or your `--out` path):
- `debug-bundle-<timestamp>.json`
- `debug-bundle-<timestamp>.md`

---

## 📬 Alpha Feedback Triage & SLA

We appreciate your time testing Mantis! We are committed to fast, transparent triage:

| Issue Type | Template Link | First-Reply SLA |
| :--- | :--- | :---: |
| **Bug Reports** | [Bug Report Form](https://github.com/amankoli09/Mantis/issues/new?template=01_bug_report.yml) | **Within 48 hours** |
| **False Positives** | [False Positive Form](https://github.com/amankoli09/Mantis/issues/new?template=02_false_positive.yml) | **Within 48 hours** |
| **Missed Routes** | [Missed Route Form](https://github.com/amankoli09/Mantis/issues/new?template=03_missed_route.yml) | **Within 48 hours** |
| **Feature Requests** | [Feature Request Form](https://github.com/amankoli09/Mantis/issues/new?template=04_feature_request.yml) | **Within 48 hours** |

When filing an issue, simply attach the generated `.json` bundle or paste the `.md` summary into the form.
