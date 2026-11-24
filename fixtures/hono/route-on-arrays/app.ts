import { Hono } from 'hono'; const app = new Hono(); app.on(['PUT', 'PATCH'], ['/items', '/things'], c => c.json({})); export default app;
