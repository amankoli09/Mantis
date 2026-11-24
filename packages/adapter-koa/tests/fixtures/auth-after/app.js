import Router from '@koa/router';
const router = new Router();
router.get('/a', ctx => { ctx.body = 'ok'; });
const auth = async (ctx, next) => next();
router.use(auth);
