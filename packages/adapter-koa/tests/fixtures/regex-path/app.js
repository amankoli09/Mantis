import Router from '@koa/router';
const router = new Router();
router.get(/^\/users\/(.+)$/, ctx => { ctx.body = 'ok'; });
