import { Hono } from 'hono'; const app = new Hono(); app.post('/body', async c => c.json([await c.req.json(), await c.req.parseBody()])); export default app;
