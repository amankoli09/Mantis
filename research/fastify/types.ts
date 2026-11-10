import Fastify from 'fastify';
import { Type, type TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { z } from 'zod';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

const app = Fastify();
app.get<{ Params: { id: string } }>('/typed/:id', async req => {
  const id: string = req.params.id;
  // @ts-expect-error declared route generic must reject treating id as a number
  const wrong: number = req.params.id;
  void wrong;
  return { id };
});
app.withTypeProvider<TypeBoxTypeProvider>().post('/typebox', {
  schema: { body: Type.Object({ name: Type.String() }) },
}, async req => {
  const name: string = req.body.name;
  return { name };
});
app.withTypeProvider<ZodTypeProvider>().post('/zod', {
  schema: { body: z.object({ name: z.string() }) },
}, async req => {
  const name: string = req.body.name;
  return { name };
});
