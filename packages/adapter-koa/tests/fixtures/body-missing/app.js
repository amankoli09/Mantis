import Router from '@koa/router';
const router = new Router();
router.post('/p', ctx => { ctx.body = ctx.body.name; });
