import Fastify from 'fastify';
export const observed = [];
export const app = Fastify();
app.addHook('onRoute', route => observed.push({method:route.method,path:route.url}));
app.post('/destructure',async ({query:{limit},body:{name}})=>({limit,name}));
