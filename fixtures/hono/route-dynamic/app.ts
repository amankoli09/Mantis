import { Hono } from 'hono'; const app = new Hono(); declare const path: string; app.get(path, c => c.json({})); export default app;
