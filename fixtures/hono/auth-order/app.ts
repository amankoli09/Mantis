import { Hono } from 'hono'; import { jwt } from 'hono/jwt'; const app = new Hono(); app.use('/private/*', jwt({ secret: 'x' })); app.get('/private/me', c => c.json({})); export default app;
