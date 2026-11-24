import Router from '@koa/router';
function buildRouter() { const router = new Router(); router.get('/factory', ctx => { ctx.body = 'ok'; }); return router; }
const appRouter = buildRouter();
