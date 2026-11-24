import Router from '@koa/router';
const router = new Router();
const auth = async (ctx, next) => next();
router.use(auth);
router.get('/a', ctx => { ctx.body = 'ok'; });
