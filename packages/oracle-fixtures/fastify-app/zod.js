import { z } from 'zod';
import { validatorCompiler, serializerCompiler } from 'fastify-type-provider-zod';
export default async function zodRoutes(app) {
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.post('/zod', {schema:{body:z.object({name:z.string().min(2),age:z.number().int().min(0).optional()})}}, async request => request.body);
}
