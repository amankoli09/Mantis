import Fastify from 'fastify';
export const observed = [];
export const app = Fastify();
app.addHook('onRoute', route => observed.push({method:route.method,path:route.url}));
app.addHook('onRequest',async function parent(){}); app.register(async child=>{child.addHook('preHandler',async function nested(){});child.get('/nested',async()=>({}));}); app.get('/sibling',async()=>({}));
