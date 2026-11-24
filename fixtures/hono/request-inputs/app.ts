import { Hono } from 'hono';

const app = new Hono();
app.post('/inputs/:id', async (c) => {
  c.req.param('id'); c.req.param(); c.req.query('search'); c.req.query(); c.req.queries('tag'); c.req.queries();
  c.req.header('x-trace'); c.req.header(); await c.req.json(); await c.req.parseBody(); await c.req.formData();
  c.req.valid('param'); c.req.valid('query'); c.req.valid('header'); c.req.valid('json'); c.req.valid('form');
  return c.text('ok');
});
