import Router from '@koa/router';
const router = new Router();
router.redirect('/old', '/new');
