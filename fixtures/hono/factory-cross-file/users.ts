import { createFactory } from 'hono/factory';

const factory = createFactory();
export const users = factory.createApp().basePath('/v1');
users.get('/users/:id', (c) => c.json({ id: c.req.param('id') }));
