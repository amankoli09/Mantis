import Router from '@koa/router';
const router = new Router();
router.get('/mounted', ctx => { ctx.body = 'ok'; });
