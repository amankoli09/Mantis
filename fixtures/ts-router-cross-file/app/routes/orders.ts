import express, { Request, Response } from 'express';

const router = express.Router();

router.post('/checkout', (req: Request, res: Response) => {
  res.status(201).json({ id: 1 });
});

export const ordersRouter = router;
