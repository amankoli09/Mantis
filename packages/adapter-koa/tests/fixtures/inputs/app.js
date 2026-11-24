import Router from '@koa/router';
import bodyParser from '@koa/bodyparser';
const router = new Router();
router.get('/read/:id', ctx => {
  const { id } = ctx.params;
  const q = ctx.query.term;
  const token = ctx.get('x-token');
  ctx.body = { id, q, token };
});
router.post('/missing', ctx => { ctx.body = ctx.request.body.title; });
bodyParser();
router.post('/body', ctx => {
  const title = ctx.body.title;
  const file = ctx.request.files.upload;
  ctx.body = { title, file };
});
