import { Hono } from 'hono'; const app = new Hono(); const first = async (_c: unknown, next: () => Promise<void>) => next(); app.get('/many', first, c => c.json({})); export default app;
