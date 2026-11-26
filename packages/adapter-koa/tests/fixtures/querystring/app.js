import Router from '@koa/router';
const router = new Router();
router.get('/q', ctx => { const raw = ctx.querystring; ctx.body = raw; });
