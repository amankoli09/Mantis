import { Hono } from 'hono'; const app = new Hono(); const users = new Hono(); users.get('/me', c => c.json({})); app.route('/api', users); export default app;
