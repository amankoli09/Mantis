# How Scanning Works

Mantis discovers backend HTTP routes, parameters, authentication rules, and mutation effects through **static analysis of source code ASTs**, without ever running or importing user code.

---

## 1. Zero-Execution Discovery

Traditional API testing tools require developers to manually write OpenAPI specs or record traffic from running servers. Spec-based tools require you to maintain external documents that inevitably drift from code.

Mantis extracts truth directly from the source code using Babel AST parsers (`@babel/parser`, `@babel/traverse`).

### Security Guarantee

Mantis **never** calls `require()`, `import()`, `eval()`, or `vm.runInContext()` on your backend code. Top-level side effects (database connections, listening sockets, scripts) are never executed during scanning.

---

## 2. The Extraction Pipeline

When you run `mantis scan <path>`, the scan pipeline executes deterministic stages:

```
Source Files (.js, .mjs, .cjs)
       │
       ▼
1. File Walker & Ignore Rules (respects .gitignore, skips node_modules, tests, build dists)
       │
       ▼
2. AST Parsing (@babel/parser with Babel TS & JSX plugins)
       │
       ▼
3. Framework Detection (locates Express imports, instances, and server entrypoints)
       │
       ▼
4. Module Graph & Route Resolution (follows require/import across files, resolves mounts & routers)
       │
       ▼
5. Parameter & Schema Inference (tracks req.params, req.query, req.body, Zod schemas)
       │
       ▼
6. Mutation Effect Classification (read, write, destructive via handler AST body analysis)
       │
       ▼
ApiModel (v1.2.0) with full file & line provenances
```

---

## 3. Route Resolution & Mount Trees

Express applications mount routers hierarchically:

```javascript
// app.js
const express = require('express');
const usersRouter = require('./routes/users');
const app = express();

app.use('/api/v1', usersRouter);
```

```javascript
// routes/users.js
const express = require('express');
const router = express.Router();

router.get('/:id', (req, res) => {
  res.json({ id: req.params.id });
});

module.exports = router;
```

Mantis statically tracks:

1. `app.use('/api/v1', usersRouter)` mounts `usersRouter` at prefix `/api/v1`.
2. Cross-file import resolves `./routes/users` to `routes/users.js`.
3. `router.get('/:id')` creates canonical endpoint `GET /api/v1/:id`.
4. Provenance is recorded:
   - Route line: `routes/users.js:5`
   - Parameter line: `routes/users.js:6` (`req.params.id`)

---

## 4. Parameter & Body Field Inference

Mantis analyzes handler ASTs to discover where the request is inspected:

- **Path parameters**: Extracted from Express route strings (e.g. `/:id`, `/:userId`) and matched to `req.params.<name>` access.
- **Query parameters**: Detected from member expressions `req.query.<name>` or destructuring `const { page, limit } = req.query`.
- **Body fields**: Detected from member expressions `req.body.<name>` or destructuring `const { name, email } = req.body`.
- **Validation schemas**: When Zod schemas are used (`schema.parse(req.body)` or `schema.safeParse(req.body)`), Mantis extracts field types, optionality, string formats (e.g. email, uuid), and numeric bounds.

---

## 5. Mutation Effect Classification

Safety requires knowing what an endpoint does before testing it. Mantis classifies every endpoint into one of four mutation effects:

| Effect            | Criteria                                                                                                                                  | Examples                      | Default Safety Action                              |
| :---------------- | :---------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------- | :------------------------------------------------- |
| **`read`**        | Idempotent HTTP methods (`GET`, `HEAD`, `OPTIONS`) with no write side-effects in handler AST.                                             | `GET /health`, `GET /users`   | **Run in safe mode**                               |
| **`write`**       | HTTP methods (`POST`, `PUT`, `PATCH`) or handler calls database mutations (e.g. Prisma `create`/`update`, Mongoose `save`, SQL `INSERT`). | `POST /users`, `PUT /items/1` | Skipped unless `--allow-write`                     |
| **`destructive`** | HTTP `DELETE` method or handler calls deletion functions (Prisma `delete`, SQL `DELETE`).                                                 | `DELETE /users/:id`           | Skipped unless `--allow-destructive` and confirmed |
| **`unknown`**     | Unresolved dynamic handlers, complex external wrappers, or ambiguous side effects.                                                        | Dynamic handlers              | **Never run**                                      |

---

## 6. Honest Confidence

Every endpoint carries a confidence score:

- **`confirmed`**: Route path, HTTP method, and mount prefix were completely resolved from static literals.
- **`uncertain`**: Route uses dynamic runtime expressions (e.g. `app.get('/' + getPrefix(), handler)`), or router was unmounted (`MT-R004`). Mantis normalizes unresolved dynamic segments to `<EXPRESSION>` and marks the endpoint as uncertain. In safe mode, uncertain endpoints are **never** executed.

---

## 7. TypeScript Extraction & Type System Support

Mantis natively analyzes TypeScript (`.ts`, `.tsx`, `.mts`, `.cts`) Express backends directly from AST representations without requiring `tsc` pre-compilation, emit steps, or build artifacts.

### A. Supported Syntax & Paradigms

- **Route Handler Generics**: Extracts typed request interfaces declared directly on Express route methods:
  ```typescript
  interface UserParams {
    id: string;
  }
  interface CreateUserBody {
    name: string;
    email: string;
  }
  router.post<UserParams, ApiResponse, CreateUserBody>('/users/:id', handler);
  ```
- **Declared Types & Interfaces**: Parses TypeScript `interface`, `type` aliases, and inline object literals into API Model parameter schemas (`string`, `number`, `boolean`, `array`, `object`, union string literals, optional properties).
- **Class-Based Controllers**: Statically binds method references on controller classes to route handlers:
  ```typescript
  class UserController {
    public static async getUser(req: Request, res: Response) { ... }
  }
  router.get('/users/:id', UserController.getUser);
  ```
- **App & Router Factories**: Statically traces factory functions that initialize and return Express applications or subrouters:
  ```typescript
  export function createApp(): express.Application { ... }
  ```
- **Validation Frameworks**: Extracts schema constraints from Joi (`Joi.object({...})`) and express-validator (`check('email').isEmail()`) alongside Zod schemas.

### B. Module Resolution Rules

- **Path Aliases (`tsconfig.json`)**: Resolves module import paths configured with `compilerOptions.paths` (e.g. `@/controllers/*` -> `src/controllers/*`), honoring `baseUrl`.
- **ESM Extension Rewriting**: Automatically maps ESM `.js` import specifiers (e.g. `import { routes } from './routes.js'`) to their corresponding source `.ts` / `.tsx` siblings.
- **Barrel Re-Exports**: Follows wildcard (`export * from './users'`) and named (`export { authRouter } from './auth'`) re-exports across directory boundaries.
- **Build Output Exclusion (`outDir`)**: Inspects `tsconfig.json` `outDir` (e.g. `dist/`, `build/`) and automatically excludes compiled JavaScript to prevent duplicate route detection when scanning a mixed workspace.

### C. Declared Types & Provenance

Parameters extracted from TypeScript interfaces and generics receive:

- `provenance.kind = "declared"`
- `provenance.filePath` and line numbers matching the TypeScript interface declaration.

When inferred handler code access (e.g. `req.params.id` as integer) conflicts with declared TypeScript types (e.g. `id: string`), Mantis emits diagnostic `MT-T001` (Type Disagreement) while preserving both perspectives for testing. When encountering complex type constructs beyond static AST evaluation (mapped types, conditional types), Mantis emits `MT-T002` (Unsupported TypeScript Type).

### D. Known Architectural Limitations

To preserve zero target code execution:

- **Destructured Loader Parameters**: Functions using object destructuring on Express app instances (e.g. `({ app }: { app: Application }) => ...`) do not bind to the global app instance.
- **Runtime Helper Path Constants**: Route paths generated by invoking external runtime helper functions (e.g. `ep(USERS, '/all', 'GET')`) cannot be evaluated without running foreign code and are safely extracted as `<EXPRESSION>` (`MT-R003`) with confidence `uncertain`.
- **Advanced Type Algebra**: Complex type gymnastics (conditional distributive types, recursive type maps) require a full TypeScript compiler type-checker and emit `MT-T002` fallback.
