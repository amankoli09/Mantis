# Compare — Mantis and Postman

*Review Date: October 22, 2026 (Mantis v0.1.0-alpha)*

Choosing the right tool depends on the engineering problem you are trying to solve.

**Mantis and Postman serve fundamentally different purposes.** They are not direct competitors, and Mantis does not attempt or claim to replace Postman. Understanding their different strengths and trade-offs will help your team determine when to use each tool, or how to combine them effectively.

---

## 1. Core Philosophy: Different Roles in the Development Lifecycle

- **Postman** is an interactive, GUI-first API workspace, client, and collaboration platform. It excels at manual API exploration, mocking endpoints, sharing curated request collections across teams, documentation publishing, and running predefined multi-step integration workflows (via Newman).
- **Mantis** is a terminal-first, automated static model extractor and safety-first runtime contract tester for Node.js backends. It reads your Express source code directly, maps every route and parameter statically without requiring an existing spec or manual collection, tests the live endpoints with deterministic fuzz cases, and links any failing contract back to the exact line of code.

---

## 2. Feature Comparison Table

| Capability | Mantis | Postman |
| :--- | :--- | :--- |
| **Primary Interface** | Terminal CLI (`mantis`) and CI automation | Graphical Desktop App, Web UI, and CLI runner (`newman`) |
| **Initial Setup Requirement** | Zero specs or collections required (point directly at source code) | Requires manually defining collections, requests, or importing an OpenAPI spec |
| **Route Discovery** | **Static AST extraction** from backend source code (finds unmodeled & hidden routes) | Manual request entry, proxy capture, or spec import |
| **Failure Diagnosis** | **Code-linked findings**: links findings to source file and line provenance | HTTP response status, headers, and body assertion logs |
| **Input Synthesis** | **Automated fuzz & boundary generation** (synthesizes invalid types, boundaries, missing fields) | Manual parameter definition or user-authored pre-request scripts |
| **Cross-Route Consistency** | **Automated**: detects error status code and response shape drift across endpoints | Manual assertion scripts per request |
| **Safety Invariants** | **Strict Host Guard & Safe Mode**: auto-skips destructive mutations and non-local URLs | Manual user control (sends whatever request the user triggers) |
| **Multi-Step Integration Workflows** | Not supported (focuses on single-endpoint contract verification) | **Supported**: chains complex multi-step user scenarios and environment variables |
| **Mock Servers & Documentation Portals** | Not supported (developer test engine) | **Supported**: hosted mock servers, public API hubs, team workspaces |
| **Framework Support** | Node.js + Express (Phase 1) | Any HTTP service regardless of language or backend framework |
| **OpenAPI 3.0 Export** | **Built-in CLI command**: `mantis scan <path> --openapi --out spec.json` | Import and export supported |

---

## 3. Five Practical Use Cases

### Use Case 1: Testing an Existing Express Backend Without an OpenAPI Specification
- **The Challenge**: A team inherits a legacy Express service with 40+ endpoints. There is no OpenAPI documentation, and maintaining a manual collection has fallen out of date.
- **Which tool to use**: **Mantis**.
- **Why**: Mantis can be pointed immediately at the backend repository (`mantis scan .`). It reconstructs the complete API Model in seconds directly from the AST, identifies all routes, query params, and body fields, and runs automated contract tests without anyone having to write a single spec.

### Use Case 2: Team Collaboration, Interactive API Exploration, and Third-Party API Integration
- **The Challenge**: Frontend and mobile engineers need to test and explore external third-party partner APIs (e.g. Stripe, Twilio), inspect webhooks, and share authenticated request examples in a shared workspace.
- **Which tool to use**: **Postman**.
- **Why**: Postman is purpose-built for interactive API exploration, graphical request building, team workspace sharing, and third-party API interaction. Mantis is not designed for general external API consumption.

### Use Case 3: Catching 500 Server Crashes on Invalid Input in CI
- **The Challenge**: You want an automated CI gate that fails if any developer commits a route that crashes with an unhandled exception (`500 Internal Server Error`) instead of returning a proper client error (`400 Bad Request` or `422`).
- **Which tool to use**: **Mantis**.
- **Why**: Mantis generates negative test cases, such as wrong data types, empty objects, and missing fields, to check how endpoints handle invalid input. If an endpoint returns a 5xx response instead of the expected 4xx response, Mantis can report the `no-5xx-on-bad-input` finding with source file and line provenance for the affected endpoint. This helps developers trace the finding back to the relevant code.

### Use Case 4: Complex Multi-Step End-to-End Business Workflows
- **The Challenge**: An e-commerce service requires validating a sequential transactional flow: authenticate user -> create shopping cart -> add item -> apply discount code -> execute payment -> verify inventory reduction.
- **Which tool to use**: **Postman** (or integration testing frameworks like Supertest/Playwright).
- **Why**: Mantis tests individual route contracts and input boundaries; it does not model complex stateful business workflows with interdependent transactional steps. Postman's collection runner and environment variable chaining excel at sequential integration journeys.

### Use Case 5: Auditing Authentication Enforcement and Preventing Route Leaks
- **The Challenge**: You need to ensure that every route declaring authentication middleware actually rejects unauthenticated requests, and confirm there are no live "shadow" routes in production that do not exist in code.
- **Which tool to use**: **Mantis**.
- **Why**: Mantis pairs static auth detection with runtime execution (`auth-enforced` oracle) and probes for live routes absent from source code (`live-route-not-in-code` rule).

---

## 4. Using Them Together

Mantis and Postman complement each other in a modern engineering workflow:

1. **Bootstrap with Mantis**:
   Run `mantis scan ./backend --openapi --out openapi.json` to extract a clean, verified OpenAPI 3.0 specification directly from your Express code.
2. **Import into Postman**:
   Import the generated `openapi.json` into Postman to instantly bootstrap a complete team collection, generate mock servers, and share requests with frontend teams.
3. **Automate with Mantis in CI**:
   Run `mantis test` in your CI pipeline to catch unhandled `500` crashes, missing input validations, and route regressions on every pull request.
4. **Author Integration Journeys in Postman**:
   Use Postman / Newman for multi-step scenario tests and business transaction verification.

*(Note on Future Export Features: Direct Postman Collection v2.1 export from Mantis is currently planned for Milestone 3 [Issue M3-06] and is not yet available in the current v0.1.0 release. The OpenAPI export path provides immediate interoperability today.)*

---

## 5. What Mantis Does NOT Do

To maintain clear expectations, here is what Mantis plainly does **not** do:

- **Mantis is not a graphical API client**: There is no desktop GUI or interactive request builder. Mantis is a terminal-first developer tool.
- **Mantis does not replace Postman or Newman**: It does not execute stateful sequential user journeys or manage mock servers.
- **Mantis does not support non-Express frameworks in Phase 1**: It does not scan Fastify, NestJS, Python, Go, or Java backends today.
- **Mantis does not execute arbitrary destructive tests by default**: Destructive testing (`DELETE`) is locked behind explicit safety flags to protect databases.
- **Mantis is not a cloud workspace**: All analysis is performed locally and deterministically on your machine or CI runner.
