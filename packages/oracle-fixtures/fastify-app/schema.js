export default async function schemaRoutes(app) {
  app.post('/schema', {
    schema: {
      body: {
        type: 'object', required: ['name'],
        properties: { name: { type: 'string', minLength: 2 }, age: { type: 'integer', minimum: 0 } },
      },
      response: { 200: { type: 'object', properties: { name: { type: 'string' } } } },
    },
  }, async (request) => ({ ...request.body, privateValue: 'fixture-only' }));
}
