import { Hono } from 'hono'; const app = new Hono(); declare const foreign: unknown; app.mount('/external', foreign as never); app.get('/local', c => c.json({})); export default app;
