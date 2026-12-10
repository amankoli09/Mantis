# Known Limitations

Mantis is an evidence-backed static analysis and contract testing tool under active development.

To ensure transparency and avoid overpromising, this document outlines what Mantis currently does and does not support in Phase 2 (`v0.2.0-alpha`).

---

## 1. Supported Scope (Phase 2)

- **Framework**: Express.js (`express`) only.
- **Runtime**: Node.js 20+ (LTS).
- **Languages**: JavaScript (CommonJS and ES Modules) and full TypeScript (`.ts`, `.tsx`, `.mts`, `.cts`) codebases.
- **Router & Architecture Patterns**:
  - `app.get()`, `app.post()`, `app.put()`, `app.patch()`, `app.delete()`, `app.all()`, `app.use()`
  - `express.Router()` subrouters, nested router trees, and `app.route()` route chains.
  - Class-based controllers (`@Controller`, static methods, instance methods passed to router).
  - App and router factory functions returning Express instances.
  - Cross-file imports and module graph traversal (`require` and `import`).
  - TypeScript `tsconfig.json` path aliases (`paths` mapping) and ESM `.js` sibling resolution.
  - Wildcard (`export *`) and named barrel re-exports.
  - Literal constant propagation and binary string concatenations (`+`).
  - Route-level parameter extraction (`req.params`, `req.query`, `req.body`).
  - TypeScript handler generics (`router.get<P, Res, Req, Query>`), interface declarations, and type aliases.
  - Zod, Joi, and express-validator validation schema extraction.

---

## 2. Current Technical Limitations

### A. Dynamic & Factory Route Registration

When route paths are generated at runtime through computed expressions, complex function evaluations, or reflection (e.g. `app.get(computePath(), handler)`), Mantis cannot resolve the exact literal string statically.

- **Handling**: Emits diagnostic `MT-R003` (Dynamic Path), records the path segment as `<EXPRESSION>`, and marks the endpoint with confidence `uncertain`. In safe mode, uncertain endpoints are never executed.

### B. Destructured Application/Router Loader Parameters

Functions that accept Express applications via destructured object patterns (e.g., `export default ({ app }: { app: Application }) => { app.get(...) }`) do not bind to the global app identifier without object binding tracking.

- **Handling**: Routes mounted on destructured parameters are tracked as known limitations (e.g. in `bulletproof-nodejs` benchmark). Explicit identifiers (`app => { app.get(...) }`) are fully resolved.

### C. Runtime Helper Path Constants

When route paths are constructed by calling foreign runtime helper functions (e.g., `ep(USERS, '/all', 'GET')` as seen in `express-generator-typescript`), Mantis adheres strictly to zero user code execution.

- **Handling**: Because Mantis never runs user code during scanning, paths returned by arbitrary function calls are safely extracted as `<EXPRESSION>` with diagnostic `MT-R003` and confidence `uncertain`.

### D. Complex Mapped & Conditional TypeScript Types

Types requiring multi-step type algebra, conditional distributive types, or compiler symbol resolution without AST literals cannot be evaluated by static AST parsers alone.

- **Handling**: Emits diagnostic `MT-T002` (Unsupported TypeScript Type), marking the parameter schema as unknown while extracting standard declared primitive types. If handler code disagrees with declared types, diagnostic `MT-T001` (Type Disagreement) is emitted.

### E. Frameworks Beyond Express (Fastify, Koa, NestJS)

Hapi backends are not supported. Fastify, Koa, NestJS, Hono, Next.js, FastAPI, and Flask use their dedicated adapters; each adapter retains framework-specific static-analysis limitations.

- **Roadmap**: Additional framework adapters will be introduced in subsequent phases utilizing the framework-agnostic `@mantis/core` interfaces.

### F. Non-JavaScript Languages (Python, Go, Java, Rust)

Mantis is strictly tailored to Node.js backend runtimes in Phase 1 and 2. It does not parse Python (FastAPI/Flask), Go (Gin/Echo), or Java (Spring Boot) ASTs.

### G. Complex Multi-Step Stateful Workflows

Mantis tests individual endpoints and generates inputs targeting input validation, parameter boundaries, and authentication boundaries.

- **Limitation**: Mantis does not execute complex transactional user journeys that require sequential multi-step dependencies (e.g. Step 1: create order -> Step 2: verify payment status -> Step 3: refund).
- **Recommendation**: Complement Mantis with integration test suites or Postman collections for business-logic workflows.

### H. Complex Dynamic Middleware Factories

Custom middleware factories that wrap route handlers in higher-order functions dynamically (without explicit Express method calls) may result in `MT-I001` (Unresolved Handler) or `MT-I002` (Unresolved Middleware). The route will still be modeled with its confirmed path and method, but parameter inference will remain conservative.

### I. Destructive Mutation Testing

While Mantis supports testing `DELETE` routes when `--allow-destructive` and `--yes` are explicitly passed, Mantis does not automatically manage database transaction rollback. Running destructive mutations on persistent databases will execute real deletions. Always test against isolated ephemeral test databases or seed fixtures.
