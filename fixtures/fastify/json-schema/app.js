import Fastify from 'fastify';
export const observed = [];
export const app = Fastify();
app.addHook('onRoute', route => observed.push({method:route.method,path:route.url}));
app.post('/schema',{schema:{body:{type:'object',required:['name'],properties:{name:{type:'string',minLength:2}}}}},async req=>req.body);
