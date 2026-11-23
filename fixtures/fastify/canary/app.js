import Fastify from 'fastify';
import { writeFileSync } from 'node:fs';
// A scan must never execute this statement.
writeFileSync(new URL('./EXECUTED.marker', import.meta.url), 'scanner executed fixture');
const app = Fastify();
app.get('/canary', async () => ({ok:true}));
export default app;
