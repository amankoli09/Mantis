import { Router } from 'express';

export const itemsRouter = Router();

itemsRouter.get('/', (_req, res) => {
  res.json([]);
});

itemsRouter.post('/', (req, res) => {
  res.status(201).json({ item: req.body });
});
