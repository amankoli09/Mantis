import Fastify from 'fastify';
export const observed = [];
export const app = Fastify();
app.addHook('onRoute', route => observed.push({method:route.method,path:route.url}));
app.register(async child=>{child.register(async inner=>{inner.get('/users',async()=>({}));},{prefix:'/v1'});},{prefix:'/api'});
