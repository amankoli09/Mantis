import express, { Request, Response } from 'express';
import { requestLogger } from './middleware/non-auth.js';
import { sessionGuard, verifyBearerToken, requireAuth } from './middleware/auth.js';
import itemsRouter from './routes/items.js';
import adminRouter from './routes/admin.js';

const app = express();

// 1. Built-in non-auth middleware
app.use(express.json());

// 2. Custom non-auth middleware
app.use(requestLogger);

declare const require: any;
// 3. Unresolvable dynamic middleware (emits MT-I002)
function getDynamicMiddleware(): string { return './middleware/dynamic'; }
const dynamicPath = getDynamicMiddleware();
const dynamicMw = require(dynamicPath);
app.use(dynamicMw);

// 4. Public route registered BEFORE app.use(sessionGuard)
app.get('/public', (req: Request, res: Response) => {
  res.json({ public: true });
});

// 5. Route-level auth middleware (requireAuth)
app.get('/custom-auth', requireAuth, (req: Request, res: Response) => {
  res.json({ custom: true });
});

// 6. Router mount BEFORE sessionGuard (itemsRouter)
app.use('/items', itemsRouter);

// 7. App-level auth middleware (sessionGuard)
app.use(sessionGuard);

// 8. Protected route registered AFTER app.use(sessionGuard)
app.get('/profile', (req: Request, res: Response) => {
  res.json({ profile: true });
});

// 9. Mount-level auth middleware (verifyBearerToken)
app.use('/admin', verifyBearerToken, adminRouter);

// 10. Shadowing demonstration (local variable named sessionGuard does not override module binding)
function shadowCheck() {
  const sessionGuard = 'local-string';
  return sessionGuard;
}

export default app;
