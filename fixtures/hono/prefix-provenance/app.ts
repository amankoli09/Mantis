import { Hono } from 'hono';

const api = new Hono().basePath('/api').basePath('/v2');
const users = new Hono().basePath('/users');
api.route('/team', users);
users.basePath('/private');
users.get('/profile', (c) => c.text('ok'));

const dynamic = new Hono();
dynamic.basePath(process.env.API_PREFIX!);
dynamic.get('/status', (c) => c.text('ok'));
