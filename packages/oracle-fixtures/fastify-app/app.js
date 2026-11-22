import Fastify from 'fastify';
import users from './users.js';

export const routes = [];
export const app = Fastify();
app.addHook('onRoute', (route) => routes.push(`${route.method} ${route.url}`));
app.get('/health', async () => ({ ok: true }));
app.register(users, { prefix: '/api' });
