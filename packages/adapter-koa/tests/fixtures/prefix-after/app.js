import Router from '@koa/router';
const router = new Router();
router.get('/status', ctx => { ctx.body = 'ok'; });
router.prefix('/api');
