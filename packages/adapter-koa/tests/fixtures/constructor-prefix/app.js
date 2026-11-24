import Router from '@koa/router';
const router = new Router({ prefix: '/api' });
router.get('/status', ctx => { ctx.body = 'ok'; });
