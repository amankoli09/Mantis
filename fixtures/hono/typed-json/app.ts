import { Hono } from 'hono';
type CreateUser = { email: string; active: boolean };
const app = new Hono();
app.post('/users', async (c) => { const body = await c.req.json<CreateUser>(); return c.json(body); });
