import { Hono } from 'hono'; const app = new Hono().basePath('/api'); app.get('/status', c => c.json({})); export default app;
