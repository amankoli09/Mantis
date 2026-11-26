import { Hono } from 'hono'; const app = new Hono(); app.get('/valid', c => c.json(c.req.valid('query'))); export default app;
