import express, { Request, Response } from 'express';
import { checkApiKey } from '../middleware/auth.js';

const router = express.Router();

// GET /items/public-items — registered BEFORE router.use(checkApiKey)
router.get('/public-items', (req: Request, res: Response) => {
  res.json({ items: [] });
});

// Router-level auth middleware
router.use(checkApiKey);

// GET /items/secret-items — registered AFTER router.use(checkApiKey)
router.get('/secret-items', (req: Request, res: Response) => {
  res.json({ secrets: [] });
});

export default router;
