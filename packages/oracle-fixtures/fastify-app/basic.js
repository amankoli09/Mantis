import basic from '@fastify/basic-auth';
export default async function basicRoutes(app) {
  await app.register(basic, {validate: async (user, password) => {if (user !== 'fixture-user' || password !== 'fixture-password') throw new Error('bad');}});
  app.get('/basic/protected', {onRequest: app.basicAuth}, async () => ({ok:true}));
  app.get('/basic/open', async () => ({ok:true}));
}
