import Router from '@koa/router';
const router = new Router();
router.get('/h', ctx => { const host = ctx.headers.host; ctx.body = host; });
