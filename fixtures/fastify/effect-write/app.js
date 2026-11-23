import Fastify from 'fastify';
import { writeFile } from 'node:fs/promises';
export const observed = [];
export const app = Fastify();
app.addHook('onRoute', route => observed.push({method:route.method,path:route.url}));
app.get('/write',async()=>{await writeFile('/dev/null','fixture');return {};});
