import { Hono } from 'hono';
import { validator } from 'hono/validator';
import { zValidator } from '@hono/zod-validator';
import { vValidator } from '@hono/valibot-validator';
import { sValidator } from '@hono/standard-validator';
const app = new Hono();
app.post('/validator', validator('json', () => ({})), zValidator('query', {}), vValidator('param', {}), sValidator('header', {}), (c) => c.json(c.req.valid('json')));
