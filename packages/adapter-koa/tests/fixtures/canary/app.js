import Router from '@koa/router';
const router = new Router();
router.options('/canary', ctx => { ctx.body = 'ok'; });
