import { Hono } from 'hono'; import { validator } from 'hono/validator'; const app = new Hono(); app.post('/users', validator('json', () => ({})), c => c.json({})); export default app;
