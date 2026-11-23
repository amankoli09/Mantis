import Fastify from 'fastify';
export const observed = [];
export const app = Fastify();
app.addHook('onRoute', route => observed.push({method:route.method,path:route.url}));
async function users(child){child.get('/users',async()=>({}));} app.register(users,{prefix:'/api'});
