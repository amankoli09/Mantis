# ADR 0014: Decorator Routing and Frameworks Boundary

## Context

In TypeScript backend ecosystems, routes are sometimes defined using decorator patterns:
- Frameworks like NestJS (`@Controller('/users')`, `@Get('/')`, `@Post('/')`) with dependency injection containers.
- Plain Express decorator libraries like `routing-controllers`, `tsoa`, and `@decorators/express`.

Issue #51 (M4-06) evaluates whether decorator-based routing should be parsed in Phase 2 (Express Adapter), or deferred to dedicated framework adapters.

## Research & Analysis

1. **NestJS Architecture**:
   NestJS is an inversion-of-control framework built on modules, dependency injection containers, and lifecycle hooks (`OnModuleInit`). Routes and controllers are not registered imperatively on an `express.Router()` instance; they are bound at runtime by the Nest container when `NestFactory.create(AppModule)` executes. Static extraction requires analyzing module dependency trees (`@Module({ imports, controllers, providers })`), global prefixes, and Nest execution contexts. NestJS support is explicitly scoped to Milestone E-03 ("NestJS Adapter"), not the Express adapter.

2. **Express Decorator Libraries (`routing-controllers`, `tsoa`, `@decorators/express`)**:
   - `routing-controllers`: Relies on `useExpressServer(app, { controllers: [...] })` and `reflect-metadata`. Controllers use `@JsonController('/users')` and `@Get('/:id')`.
   - `tsoa`: Generates Swagger/OpenAPI specs from TypeScript decorators during a build step and produces an explicit route file (`routes.ts`) containing standard Express calls.
   - `@decorators/express`: Attaches routes via `attachControllers(app, [UserController])`.

3. **Static Analysis vs Runtime Reflection**:
   Plain Express routing relies on explicit JavaScript/TypeScript expressions (`app.use()`, `router.get()`, `controller.register(router)`). Decorator metadata extraction requires evaluating experimental TypeScript decorators and reflection metadata without instantiating or executing user classes (which violates the safety rule: *Never execute user code during scanning*).

## Decision

1. **Phase 2 Scope**:
   The Express adapter statically supports standard class and factory patterns:
   - Factory functions returning an app or router (`createApp()`, `buildRouter()`).
   - Class methods used as route handlers (`router.get('/', controller.list)`, `router.get('/', controller.list.bind(controller))`, `router.get('/', new Controller().list)`).
   - Controller registration patterns (`controller.register(router)`, `controller.routes(router)`).
   - Provenance (`filePath`, `line`) links directly to the class method source declaration.

2. **Decorator Routing & Frameworks Boundary**:
   - Full decorator frameworks (NestJS) are deferred to **Milestone E-03 (NestJS Adapter)**, where a dedicated module-aware scanner will understand Nest modules and dependency injection.
   - For plain Express apps using dynamic dependency injection containers (e.g. InversifyJS `container.get(...)`) where routes or handlers cannot be statically resolved, Mantis honestly reports the unresolved handler with diagnostic code `MT-I001` and reason `'needs-runtime'`, rather than silently dropping routes.

## Consequences

- Express adapter remains lightweight and deterministic, without requiring runtime evaluation or `reflect-metadata` mocking.
- Users of standard TypeScript Express patterns (controllers, factories, bound handlers) get 100% accurate extraction and provenance.
- Clear architectural boundary between the Express adapter (M4) and future framework adapters (E-03).
