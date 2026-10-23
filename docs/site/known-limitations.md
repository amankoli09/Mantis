# Known Limitations

Mantis is an evidence-backed static analysis and contract testing tool under active development.

To ensure transparency and avoid overpromising, this document outlines what Mantis currently does and does not support in Phase 1 (`v0.1.0`).

---

## 1. Supported Scope (Phase 1)

- **Framework**: Express.js (`express`) only.
- **Runtime**: Node.js 20+ (LTS).
- **Languages**: JavaScript (CommonJS and ES Modules) and TypeScript codebases.
- **Router Patterns**:
  - `app.get()`, `app.post()`, `app.put()`, `app.patch()`, `app.delete()`, `app.all()`, `app.use()`
  - `express.Router()` subrouters, nested router trees, and `app.route()` route chains.
  - Cross-file imports and module graph traversal (`require` and `import`).
  - Literal constant propagation and binary string concatenations (`+`).
  - Route-level parameter extraction (`req.params`, `req.query`, `req.body`).
  - Zod validation schema extraction (`z.object({...}).parse(req.body)`).

---

## 2. Current Technical Limitations

### A. Dynamic & Factory Route Registration
When route paths are generated at runtime through computed expressions, complex function evaluations, or reflection (e.g. `app.get(computePath(), handler)`), Mantis cannot resolve the exact literal string statically.
- **Handling**: Emits diagnostic `MT-R003` (Dynamic Path), records the path segment as `<EXPRESSION>`, and marks the endpoint with confidence `uncertain`. In safe mode, uncertain endpoints are never executed.

### B. Frameworks Beyond Express (Fastify, Koa, NestJS)
Fastify, Koa, Hapi, and NestJS backends are not yet supported by `@mantis/adapter-express`.
- **Roadmap**: Additional framework adapters will be introduced in subsequent phases utilizing the framework-agnostic `@mantis/core` interfaces.

### C. Non-JavaScript Languages (Python, Go, Java, Rust)
Mantis is strictly tailored to Node.js backend runtimes in Phase 1 and 2. It does not parse Python (FastAPI/Flask), Go (Gin/Echo), or Java (Spring Boot) ASTs.

### D. Complex Multi-Step Stateful Workflows
Mantis tests individual endpoints and generates inputs targeting input validation, parameter boundaries, and authentication boundaries.
- **Limitation**: Mantis does not execute complex transactional user journeys that require sequential multi-step dependencies (e.g. Step 1: create order -> Step 2: verify payment status -> Step 3: refund).
- **Recommendation**: Complement Mantis with integration test suites or Postman collections for business-logic workflows.

### E. Complex Dynamic Middleware Factories
Custom middleware factories that wrap route handlers in higher-order functions dynamically (without explicit Express method calls) may result in `MT-I001` (Unresolved Handler) or `MT-I002` (Unresolved Middleware). The route will still be modeled with its confirmed path and method, but parameter inference will remain conservative.

### F. Destructive Mutation Testing
While Mantis supports testing `DELETE` routes when `--allow-destructive` and `--yes` are explicitly passed, Mantis does not automatically manage database transaction rollback. Running destructive mutations on persistent databases will execute real deletions. Always test against isolated ephemeral test databases or seed fixtures.
