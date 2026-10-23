# Auth and Exposure Audit Fixture (`fixtures/auth-audit`)

This fixture verifies the static `mantis audit` command across all four exposure cases:

1. **Protected (Auth Evidence Found)**:
   - `GET /api/profile` (covered by app-level `verifyToken`)
   - `PUT /api/profile` (covered by app-level `verifyToken`)
   - `GET /api/secured/items` (covered by router-level `verifyToken`)
   - `POST /api/secured/items` (covered by router-level `verifyToken`)
   - Positive evidence signal: `header:authorization:Bearer` in `middleware/auth.js`.

2. **Before-Middleware (Ordering Pitfall)**:
   - `POST /api/early-webhook` (registered before `app.use(verifyToken)` in the same app/router).
   - No auth evidence found. Mutating write effect flags it for **review first**.

3. **Sibling-Router (Ordering Pitfall)**:
   - Sibling router `unsecuredRouter` mounted at `/api/unsecured` without auth middleware.
   - Sibling router `securedRouter` mounted at `/api/secured` with `router.use(verifyToken)`.
   - `DELETE /api/unsecured/records/:id`: No auth evidence found. Destructive effect flags it for **review first**.
   - `GET /api/unsecured/feed`: No auth evidence found. Read-only effect.

4. **No Evidence (Standalone)**:
   - `GET /health`: No auth evidence found. Read-only.
   - `POST /auth/login`: Mutating write endpoint with no auth evidence found. When configured in `mantis.config.json` with a reason (`"Public user authentication and token exchange"`), it is moved out of "review first" into **intended-public**.
