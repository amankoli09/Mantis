import express, { Request, Response } from 'express';

const router = express.Router();

router.get('/health', (req: Request, res: Response) => {
  res.send('ok');
});

router.post('/status', (req: Request, res: Response) => {
  res.json({ healthy: true });
});

export default router;
