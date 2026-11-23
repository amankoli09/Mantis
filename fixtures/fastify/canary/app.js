import Fastify from 'fastify';
import { writeFileSync } from 'node:fs';
// A scan must never execute this statement.
writeFileSync(new URL('./EXECUTED.marker', import.meta.url), 'scanner executed fixture');
export const observed = [];
export const app = Fastify();
app.addHook('onRoute', route => observed.push({method:route.method,path:route.url}));
app.get('/canary', async () => ({ok:true}));
