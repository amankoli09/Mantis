import Fastify from 'fastify';
export const observed = [];
export const app = Fastify();
app.addHook('onRoute', route => observed.push({method:route.method,path:route.url}));
app.head('/head', async () => ({})); app.get('/head', async () => ({}));
