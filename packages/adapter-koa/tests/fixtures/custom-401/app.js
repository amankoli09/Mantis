import Router from '@koa/router';
const router = new Router();
router.get('/guarded', async ctx => { if (!ctx.state.user) ctx.throw(401); ctx.body = 'ok'; });
