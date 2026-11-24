import Router from '@koa/router';
const router = new Router();
for (const path of paths) router.get(path, ctx => { ctx.body = 'ok'; });
