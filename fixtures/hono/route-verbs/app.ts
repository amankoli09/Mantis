import { Hono } from 'hono'; const app = new Hono(); app.get('/items', c => c.json({})); app.post('/items', c => c.json({})); app.all('/all', c => c.json({})); export default app;
