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

| Effect | Criteria | Examples | Default Safety Action |
| :--- | :--- | :--- | :--- |
| **`read`** | Idempotent HTTP methods (`GET`, `HEAD`, `OPTIONS`) with no write side-effects in handler AST. | `GET /health`, `GET /users` | **Run in safe mode** |
| **`write`** | HTTP methods (`POST`, `PUT`, `PATCH`) or handler calls database mutations (e.g. Prisma `create`/`update`, Mongoose `save`, SQL `INSERT`). | `POST /users`, `PUT /items/1` | Skipped unless `--allow-write` |
| **`destructive`** | HTTP `DELETE` method or handler calls deletion functions (Prisma `delete`, SQL `DELETE`). | `DELETE /users/:id` | Skipped unless `--allow-destructive` and confirmed |
| **`unknown`** | Unresolved dynamic handlers, complex external wrappers, or ambiguous side effects. | Dynamic handlers | **Never run** |

---

## 6. Honest Confidence

Every endpoint carries a confidence score:

- **`confirmed`**: Route path, HTTP method, and mount prefix were completely resolved from static literals.
- **`uncertain`**: Route uses dynamic runtime expressions (e.g. `app.get('/' + getPrefix(), handler)`), or router was unmounted (`MT-R004`). Mantis normalizes unresolved dynamic segments to `<EXPRESSION>` and marks the endpoint as uncertain. In safe mode, uncertain endpoints are **never** executed.
