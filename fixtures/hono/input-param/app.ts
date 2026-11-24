import { Hono } from 'hono'; const app = new Hono(); app.get('/users/:id', c => c.json(c.req.param('id'))); export default app;
