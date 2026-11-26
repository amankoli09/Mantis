import Router from '@koa/router';
const router = new Router();
router.post('/validated', ctx => { ctx.body = 'ok'; });
