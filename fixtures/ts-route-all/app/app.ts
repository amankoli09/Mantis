import express, { Request, Response } from 'express';

const app = express();

app.all('/health', (req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

app.get('/users', (req: Request, res: Response) => {
  res.json([]);
});

export default app;
