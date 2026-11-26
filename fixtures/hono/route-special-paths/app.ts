import { Hono } from 'hono'; const app = new Hono(); app.get('/files/*', c => c.json({})); app.get('/users/:id{[0-9]+}', c => c.json({})); export default app;
