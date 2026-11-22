export default async function users(app) {
  app.get('/users/:id', async (request) => ({ id: request.params.id }));
  app.post('/users', async () => ({ created: true }));
}
