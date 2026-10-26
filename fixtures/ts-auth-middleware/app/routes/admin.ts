import express, { Request, Response } from 'express';

const router = express.Router();

// GET /admin/dashboard — protected via mount-level verifyBearerToken
router.get('/dashboard', (req: Request, res: Response) => {
  res.json({ dashboard: true });
});

export default router;
