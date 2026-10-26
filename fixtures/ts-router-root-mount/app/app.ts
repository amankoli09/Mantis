import express, { Request, Response } from 'express';
import routes from './routes.js';

const app = express();

// Mount router at root without explicit path prefix
app.use(routes);

app.get('/root', (req: Request, res: Response) => {
  res.send('root');
});

export default app;
