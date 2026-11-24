import Koa from 'koa';
import Router from '@koa/router';
const app = new Koa();
const router = new Router();
router.get('/detected', ctx => { ctx.body = 'ok'; });
app.use(router.routes());
