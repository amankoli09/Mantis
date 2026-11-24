import { Hono } from 'hono'; const app = new Hono(); app.get('/first', c => c.json({})).post('/second', c => c.json({})); export default app;
