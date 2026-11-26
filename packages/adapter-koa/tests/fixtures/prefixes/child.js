import Router from '@koa/router';
const child = new Router({ prefix: '/child' });
child.get('/profile', ctx => { ctx.body = 'profile'; });
export default child;
