import express, { Request, Response } from 'express';

const router = express.Router();

router.get('/metrics', (req: Request, res: Response) => {
  res.json({ count: 42 });
});

export default router;
