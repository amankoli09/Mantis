import Router from '@koa/router';
import passport from 'koa-passport';
const router = new Router();
router.get('/p', passport.authenticate('jwt'), ctx => { ctx.body = 'ok'; });
