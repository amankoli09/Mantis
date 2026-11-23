import zodRoutes from './zod.js';
import basicRoutes from './basic.js';
import bearerRoutes from './bearer.js';
import { importedHandler } from './handlers.js';
import jwtRoutes from './jwt.js';
import typeboxRoutes from './typebox.js';
import Fastify from 'fastify';
import users from './users.js';
import schemaRoutes from './schema.js';

export const routes = [];
export const app = Fastify();
app.addHook('onRoute', (route) => routes.push(`${route.method} ${route.url}`));
app.get('/health', async () => ({ ok: true }));
app.register(users, { prefix: '/api' });

app.register(schemaRoutes);

export const hookEvents = [];
app.addHook('preHandler', async function globalHook() { hookEvents.push('preHandler:globalHook'); });
app.register(async child => {
  child.addHook('onRequest', async function childHook() { hookEvents.push('onRequest:childHook'); });
  child.get('/hooks/private', { preHandler: async function routeHook() { hookEvents.push('preHandler:routeHook'); } }, async () => ({ ok: true }));
});
app.register(async sibling => { sibling.get('/hooks/sibling', async () => ({ ok: true })); });
app.addHook('onRequest', async function lateHook() { hookEvents.push('onRequest:lateHook'); });

app.register(typeboxRoutes);

app.register(jwtRoutes);

app.post('/imported-handler', importedHandler);

app.register(bearerRoutes);

app.register(basicRoutes);

app.register(zodRoutes);
