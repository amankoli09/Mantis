import { Hono } from 'hono';
export const app = new Hono().basePath('/api');
app.get('/users/:id', c => c.json({ id: c.req.param('id') }));
app.post('/users', async c => c.json(await c.req.json()));
