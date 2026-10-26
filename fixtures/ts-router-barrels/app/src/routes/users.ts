import { Router } from 'express';

export const usersRouter = Router();

usersRouter.get('/', (_req, res) => {
  res.json([]);
});

usersRouter.get('/:id', (req, res) => {
  res.json({ id: req.params.id });
});
