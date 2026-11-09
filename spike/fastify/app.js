/* eslint-disable */
const fastify = require('fastify')();
fastify.get('/health', async () => ({ ok: true }));
fastify.post('/items', async () => ({ created: true }));
