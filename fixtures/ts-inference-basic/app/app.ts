import express, { Request, Response, NextFunction } from 'express';
import { listItems } from './controllers/items.js';

const app = express();

// 1. Dot access on query, params, body & duplicate access
app.post('/posts/:id', (req: Request, res: Response) => {
  const id = req.params.id;
  const search = req.query.search;
  const title1 = req.body.title;
  const title2 = req.body.title;
  res.json({ id, search, title1, title2 });
});

// 2. Bracket access with string literals
app.post('/bracket', (req: Request, res: Response) => {
  const sort = req['query']['sort'];
  const content = req.body['content'];
  res.json({ sort, content });
});

// 3. Destructuring with rename
app.post('/destructure', (req: Request, res: Response) => {
  const { author, category: cat } = req.body;
  res.json({ author, cat });
});

// 4. Request parameter named 'request'
app.get('/request-param', (request: Request, res: Response) => {
  const tag = request.query.tag;
  res.json({ tag });
});

// 5. Request parameter named 'r'
app.post('/r-param', (r: Request, res: Response) => {
  const { data } = r.body;
  res.json({ data });
});

// 6. Imported controller function
app.get('/items', listItems);

// 7. Handler array where last one is the handler
const middlewareA = (req: Request, res: Response, next: NextFunction) => next();
const middlewareB = (req: Request, res: Response, next: NextFunction) => next();
app.post('/articles', [middlewareA, middlewareB, (req: Request, res: Response) => {
  const { slug } = req.body;
  res.json({ slug });
}]);

// 8. Whole-object passing (deliberately skipped guessing fields)
function saveToDb(body: any) { return body; }
app.post('/raw', (req: Request, res: Response) => {
  saveToDb(req.body);
  res.send('ok');
});

// 9. Unresolvable handler
function getDynamicHandler() { return (req: Request, res: Response) => res.send('dynamic'); }
app.get('/dynamic', getDynamicHandler());

// 10. Shadowed req inside nested function
app.get('/shadow', (req: Request, res: Response) => {
  const page = req.query.page;
  const sub = [{ name: 'test' }].map((req) => req.name);
  res.json({ page, sub });
});

export default app;
