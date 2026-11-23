import jwt from '@fastify/jwt';
export default async function jwtRoutes(app) {
  app.register(jwt, {secret: 'trusted-fixture-only-secret'});
  app.get('/jwt/protected', {onRequest: async request => { await request.jwtVerify(); }}, async () => ({ok:true}));
  app.get('/jwt/open', async () => ({ok:true}));
}
