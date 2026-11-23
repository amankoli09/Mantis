import { Type } from '@sinclair/typebox';
export const body = Type.Object({title: Type.String({minLength: 2}), count: Type.Integer({minimum: 0}), note: Type.Optional(Type.String())});
export default async function typeboxRoutes(app) {
  app.post('/typebox', {schema: {body}}, async request => request.body);
}
