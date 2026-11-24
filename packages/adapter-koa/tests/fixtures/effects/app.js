import Router from '@koa/router';
const router = new Router();
router.get('/write', async ctx => { await db.create({ value: 1 }); ctx.body = 'ok'; });
router.get('/remove', async ctx => { await fs.unlink('temp'); ctx.body = 'ok'; });
router.post('/create', async ctx => { ctx.body = 'ok'; });
