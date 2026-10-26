import express, { Request, Response } from 'express';

export const itemsRouter = express.Router();

itemsRouter.get('/all', (req: Request, res: Response) => {
  res.json([]);
});
