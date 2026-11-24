import { Hono } from 'hono';
import { writeFile, unlink } from 'node:fs/promises';

const app = new Hono();
declare const db: { user: { create(value: unknown): Promise<unknown> } };
declare const jobs: { add(name: string, data: unknown): Promise<void> };
declare const mailer: { sendMail(message: unknown): Promise<void> };

app.post('/sync', async c => { await fetch('https://example.test/sync', { method: 'POST' }); return c.json({}); });
app.post('/files', async c => { await writeFile('/tmp/report', 'ok'); return c.json({}); });
app.post('/db', async c => { await db.user.create({ name: 'Ada' }); return c.json({}); });
app.delete('/records/:id', async c => { await db.user.create({ id: c.req.param('id') }); await unlink('/tmp/old'); return c.json({}); });
app.post('/jobs', async c => { await jobs.add('send-report', {}); return c.json({}); });
app.post('/mail', async c => { await mailer.sendMail({ to: 'user@example.test' }); return c.json({}); });

export default app;
