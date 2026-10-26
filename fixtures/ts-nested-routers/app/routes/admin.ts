import express, { Request, Response } from 'express';

const router = express.Router();

router.get('/metrics', (req: Request, res: Response) => {
  res.json({ active: true });
});

export default router;
