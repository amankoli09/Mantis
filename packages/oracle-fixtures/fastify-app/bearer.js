import bearer from '@fastify/bearer-auth';
export default async function bearerRoutes(app) {
  await app.register(bearer, {keys: new Set(['trusted-fixture-token']), addHook: false});
  app.get('/bearer/protected', {onRequest: app.verifyBearerAuth}, async () => ({ok:true}));
  app.get('/bearer/open', async () => ({ok:true}));
}
