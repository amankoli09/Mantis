import { Hono } from 'hono';
import { users } from './users';

const app = new Hono();
app.route('/api', users);
users.get('/health', (c) => c.text('ok'));
