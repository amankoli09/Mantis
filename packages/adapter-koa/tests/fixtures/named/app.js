import Router from '@koa/router';
const router = new Router();
router.get('profile', '/profile', ctx => { ctx.body = 'ok'; });
