import Router from '@koa/router';
const router = new Router();
router.get(['/one', '/two'], ctx => { ctx.body = 'ok'; });
