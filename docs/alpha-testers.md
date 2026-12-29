# Mantis Alpha Tester Kit & Feedback Guide

Welcome to the **Mantis Alpha Tester Kit**! This guide helps you evaluate the early Express release, report discrepancies, and provide feedback. JavaScript and TypeScript Express projects are in scope; Fastify, NestJS and other frameworks are not supported yet.

Participation is voluntary. Before sharing feedback, agree with the maintainer on what may be recorded, where it will be stored, and whether an anonymized summary may be published. You may skip questions or stop at any time. Do not send source code, credentials, identifying details, or project artifacts unless you specifically choose to and have permission to share them. A written summary without files is enough.

---

## 🔒 Privacy & Telemetry Commitment

> [!IMPORTANT]
> **Mantis does not automatically upload your source code or collect telemetry.**
>
> A scan reads source locally and does not execute your application. A live test sends HTTP requests to the target server you select. Use a local development server with disposable data and credentials. The TUI skips write and destructive routes, but a route classified as read-only can still have effects Mantis cannot infer.

## Install the alpha tarball

Get the exact tarball from the Mantis maintainer, then in your Express project run:

```bash
npm install --save-dev /absolute/path/to/mantis-0.2.0-alpha.0.tgz
npx --no-install mantis --version
```

The version should match the tarball you were given. `--no-install` prevents npx from silently downloading a different package. You do not need to publish or install an npm registry package for this test.

Installing a package can run installation scripts and modify your dependency files. Use a disposable copy of your project if you prefer. The maintainer should provide the exact version and tarball only after the release prerequisites have been checked.

---

## ⏱️ 15-Minute Alpha Test Plan

You can complete this test on any Node.js + Express backend codebase.

### Step 1: Scan Your Application (3 minutes)

From your Express project root, run:

```bash
npx --no-install mantis scan . --verbose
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
npx --no-install mantis scan . --openapi --out openapi.json
```

- **What to look for**:
  - Open `openapi.json` in Swagger Editor or your favorite API client.
  - Check whether parameter schemas, auth requirements, and paths match your expectations.

---

### Step 3: Dry-Run Safe Test Plan (5 minutes)

Evaluate what test mutations Mantis plans without sending any HTTP requests:

```bash
npx --no-install mantis test . --dry-run --base-url http://127.0.0.1:3000
```

- **What to look for**:
  - Does the test plan generate valid boundary, type-mutation, and auth test cases?
  - Notice that by default, Mantis only exercises `read` endpoints in safe mode.

---

### Step 4: Run Safe Contract Tests (Optional, 5 minutes)

If you have a local development or staging instance of your API running locally (e.g. `http://127.0.0.1:3000`):

```bash
npx --no-install mantis test . --base-url http://127.0.0.1:3000
```

- **What to look for**:
  - Did any unexpected 500 errors or unhandled exceptions surface?
  - Did Mantis catch any stack trace leaks (`MT-002`) or unhandled missing body fields (`MT-001`)?

---

### Step 5: Try the interactive Explorer (optional)

In an interactive terminal, run:

```bash
npx --no-install mantis ui . --base-url http://127.0.0.1:3000
```

Press Enter to explore routes, Space to mark routes, and `R` to run the marked routes (or all routes if none are marked). Review the summary and use `e` to export a report. If nothing is listening at the base URL, Mantis starts your server automatically (see `server` in [config.md](config.md)); an already running server is reused and left untouched. Press Escape or Ctrl+C during a run to cancel.

Review the discovered routes before testing: static analysis can miss dynamic routes and cannot prove that a route is safe or that authentication is absent.
Some routes may be invisible to static analysis without a diagnostic, so compare the output with routes you already know; absence of warnings is not proof of complete discovery.

---

## 📦 How to Report Issues with `mantis bundle`

When reporting a bug, false positive, or missed route, please generate a sanitized debug bundle:

```bash
npx --no-install mantis bundle .
```

### What `mantis bundle` Does:
1. **Source files**: The bundle does not intentionally copy source file contents. It can contain route names and request or response excerpts, which may themselves contain sensitive information.
2. **Redaction**: Attempts to redact common sensitive headers and configured credentials. Inspect the generated files for secrets and sensitive project information before sharing them; automatic redaction cannot guarantee removal of every secret.
3. **Local paths**: Attempts to replace absolute user paths with relative workspace locations. Check the files before sharing them.
4. **Interactive Preview**: Previews both Markdown and JSON summaries and asks for confirmation before writing anything.
5. **No Network**: Does not upload or transmit anything over the network.
6. **Anonymization Option**:
   ```bash
   npx --no-install mantis bundle . --anonymize
   ```
   Replaces all proprietary endpoint paths with `/seg1/seg2/:seg3` and field names with `field1`, `field2`.

Two files will be generated under `.mantis/` (or your `--out` path):
- `debug-bundle-<timestamp>.json`
- `debug-bundle-<timestamp>.md`

---

## 📬 Alpha Feedback Triage & SLA

We appreciate your time testing Mantis! Please share only information you are comfortable disclosing:

| Issue Type | Template Link |
| :--- | :--- |
| **Bug Reports** | [Bug Report Form](https://github.com/amankoli09/Mantis/issues/new?template=01_bug_report.yml) |
| **False Positives** | [False Positive Form](https://github.com/amankoli09/Mantis/issues/new?template=02_false_positive.yml) |
| **Missed Routes** | [Missed Route Form](https://github.com/amankoli09/Mantis/issues/new?template=03_missed_route.yml) |
| **Feature Requests** | [Feature Request Form](https://github.com/amankoli09/Mantis/issues/new?template=04_feature_request.yml) |

Before attaching a `.json` bundle or pasting a `.md` summary, inspect it and remove anything you do not want to share. A short written description is also useful. Please tell us which framework and version you use, what you expected, what happened, and whether you would use Mantis again.

### Common feedback questions

1. Did installation and the scan complete? If not, where did you stop?
2. Compared with routes you know, what seemed missing, incorrect, or uncertain? Do not share route names unless you want to.
3. What was confusing or slow, and what would have helped?
4. Which results did you trust or distrust, and why?
5. If you chose to run the dry run, live test, or TUI, what happened? These are optional.
6. Which backend frameworks do you use or need next, and for what kind of work?
7. May the maintainer record an anonymized summary and its date? State any restrictions.

The maintainer records completed and incomplete attempts separately in the [Gate A evidence ledger](./gate-a-evidence.md). Three completed exercises are a small qualitative alpha, not an accuracy benchmark.
