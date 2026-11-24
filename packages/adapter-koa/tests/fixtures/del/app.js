import Router from '@koa/router';
const router = new Router();
router.del('/gone', ctx => { ctx.body = 'gone'; });
