import Router from '@koa/router';
const router = new Router();
router.register('/batch', ['GET', 'POST'], [ctx => { ctx.body = 'ok'; }]);
