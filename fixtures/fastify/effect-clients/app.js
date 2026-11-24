import Fastify from 'fastify';
import * as http from 'node:http';
export const observed = [];
export const app = Fastify();
app.addHook('onRoute', route => observed.push({method:route.method,path:route.url}));
app.get('/client-delete', async () => {
  return http.request('https://example.test', {method:'DELETE'});
});
