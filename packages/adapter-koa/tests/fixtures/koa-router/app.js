import Router from 'koa-router';
const router = new Router();
router.get('/legacy', ctx => { ctx.body = 'ok'; });
