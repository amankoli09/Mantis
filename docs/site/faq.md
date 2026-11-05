# Frequently Asked Questions (FAQ)

Answers to common questions regarding Mantis's architecture, philosophy, and practical usage.

---

## 1. What is Mantis?

Mantis is an automated, framework-agnostic static analysis security and testing tool for backend REST APIs. It parses your backend source code into an Abstract Syntax Tree (AST), constructs a deterministic **API Model** of all endpoints, parameters, and authentication requirements, and executes safe contract tests against the running server.

When an endpoint fails a contract test, Mantis pinpoints the exact file and line number in your codebase where the unhandled error occurred.

---

## 2. Does Mantis require an OpenAPI / Swagger specification?

**No.** Mantis is designed specifically for codebases that lack OpenAPI specifications, or where specifications have drifted out of sync with real code. Mantis extracts the API Model directly from your source code.

If you *need* an OpenAPI specification for downstream tooling, Mantis can generate and export an OpenAPI 3.0 document directly from your code via `mantis scan <path> --openapi --out openapi.json`.

---

## 3. Does Mantis execute my application code during scanning?

**Never.** Static scanning uses Babel AST analysis exclusively. Mantis does not import, require, or run your application files. Database connections, listening sockets, and top-level side effects are never invoked during scanning.

---

## 4. How does Mantis ensure it won't delete my database?

Mantis operates under a strict **Safety Model**:
1. By default, only endpoints classified with mutation effect `read` (such as `GET` routes) are executed.
2. `write` mutations require explicit opt-in via `--allow-write`.
3. `destructive` mutations (`DELETE`) require both `--allow-destructive` and explicit confirmation (`--yes`).
4. Endpoints with `unknown` effects or `uncertain` confidence are never executed.
5. Safe-mode connections validate DNS answers at connection time and allow only loopback addresses; `--allow-remote` opts into remote targets.

---

## 5. Which languages and frameworks are supported?

In Phase 1, Mantis supports **JavaScript / Node.js with Express**.

Phase 2 will introduce TypeScript type inference (via `ts-morph`) and adapters for Fastify and NestJS. The core engine (`@mantis/core`) and runner (`@mantis/runner`) are completely framework-agnostic.

---

## 6. How does Mantis compare to Postman?

Postman is an interactive API client, collection workspace, and mock server designed for manual exploration and collaborative request authoring.

Mantis is an automated, static-first contract tester and vulnerability engine. It automatically finds routes in your source code, plans fuzz and mutation test cases, and maps runtime failures back to source code lines.

For a full breakdown and 5 practical use cases, see the [Mantis vs Postman Comparison](compare.html).

---

## 7. Can I integrate Mantis into CI/CD pipelines?

**Yes.** Mantis is terminal-first and returns standard exit codes (`0` for clean, `1` for findings meeting the failure threshold, `2` for configuration/safety errors).

In CI, run:
```bash
mantis test . --base-url http://127.0.0.1:3000 --fail-on error --json --out mantis-report.json
```
