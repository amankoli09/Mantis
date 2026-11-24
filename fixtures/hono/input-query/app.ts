import { Hono } from 'hono'; const app = new Hono(); app.get('/search', c => c.json([c.req.query('q'), c.req.queries('tag')])); export default app;
