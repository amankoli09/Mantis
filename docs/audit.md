# Mantis Auth and Exposure Audit (`mantis audit`)

The `mantis audit` command performs a **purely static, zero-network-traffic** security audit of your backend API endpoints and middleware authentication chains. It reconstructs the exact middleware execution order per route and categorizes every endpoint into a clear review list for security teams, lead developers, and release sign-offs.

---

## 🎯 Motivation

A traditional HTTP client or integration test suite cannot tell you which endpoints are protected because it only observes HTTP responses—it cannot see the middleware chain or detect whether a route was registered before or after an `app.use(auth)` middleware.

`mantis audit` inspects the AST of your Express application and identifies:
1. Endpoints with verified authentication middleware evidence.
2. Endpoints with **no auth evidence found**.
3. High-priority **Review First** endpoints: mutating endpoints (`POST`, `PUT`, `PATCH`, `DELETE`) with no auth evidence found.
4. **Intended-public** endpoints explicitly documented in `mantis.config.json` with a human-authored justification.

---

## 🛡️ Strict Wording Guarantee (No Overclaiming)

Static analysis tools inspect local source code, but cannot observe external infrastructure such as API gateways, reverse proxy authenticators, or VPC firewalls.

To prevent dangerous false assumptions:
- **No output ever says an endpoint "has no auth" or is "unprotected".**
- Every line describing an endpoint without positive middleware evidence states: **`no evidence found`** (or `no auth evidence found`).
- Endpoints are never labeled "public" unless explicitly configured in `mantis.config.json`'s `public` list with a required reason.

---

## 🔍 Ordering Pitfalls Detected

Express middlewares execute in the strict order they are registered. `mantis audit` detects common architectural ordering pitfalls:

1. **Before-Middleware Ordering Pitfall**:
   A route is registered *before* an `app.use(auth)` middleware in the same router or app file. Because Express does not apply middlewares retrospectively, that route remains uncovered by the auth middleware:
   ```javascript
   // ⚠️ Ordering pitfall: registered BEFORE app.use(sessionGuard)
   app.post('/api/webhook', handleWebhook);

   app.use(sessionGuard);

   app.get('/api/profile', getProfile);
   ```

2. **Sibling-Router Ordering Pitfall**:
   Two sibling routers are mounted on the same parent application, but only one sibling is protected with auth middleware:
   ```javascript
   // Sibling A: Protected
   app.use('/api/admin', verifyBearerToken, adminRouter);

   // Sibling B: Mounted without auth middleware
   app.use('/api/unsecured', unsecuredRouter);
   ```

---

## ⚙️ Configuration: Intended-Public Endpoints

In REST APIs, certain endpoints are intentionally unauthenticated (e.g., login, registration, public health checks).

Document these endpoints in `mantis.config.json` under the `public` array. Each entry requires a documented `reason`:

```json
{
  "baseUrl": "http://localhost:3000",
  "allowedEffects": ["read"],
  "public": [
    {
      "endpoint": "POST /auth/login",
      "reason": "Public user authentication and credential exchange"
    },
    {
      "endpoint": "GET /health",
      "reason": "Public load balancer liveness probe"
    }
  ]
}
```

Configured endpoints with a valid reason are:
1. **Excluded from the "Review First" list**.
2. Grouped in their own **"Intended-Public Endpoints (Documented in Configuration)"** section with their documented rationale.

---

## 💻 CLI Usage & CI Gating

### Run an Interactive Audit:
```bash
pnpm mantis audit
```

### Export Machine-Readable JSON:
```bash
pnpm mantis audit --json --out audit-report.json
```

### Export Markdown with Source Links:
```bash
pnpm mantis audit --markdown --out audit-report.md
```

### Gate CI Pipelines (`--fail-on review-first`):
To prevent unreviewed mutating endpoints from reaching production, configure `mantis audit` in your CI pipeline with `--fail-on review-first`. The command will exit with code **1** if any mutating endpoint lacks auth evidence and is not documented in configuration:

```bash
pnpm mantis audit --fail-on review-first
```
