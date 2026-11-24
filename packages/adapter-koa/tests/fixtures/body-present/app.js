import Router from '@koa/router';
import bodyParser from '@koa/bodyparser';
const router = new Router();
bodyParser();
router.post('/p', ctx => { ctx.body = ctx.request.body.name; });
