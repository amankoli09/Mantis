import express, { Request, Response } from 'express';

const router = express.Router();

router.get('/profile', (req: Request, res: Response) => {
  res.json({ ok: true });
});

export default router;
