import express, { Request, Response } from 'express';

const router = express.Router();

function getDetailSegment(): string {
  return ':id';
}

// GET /api/products — static literal path, resolvable
router.get('/products', (req: Request, res: Response) => {
  res.json([]);
});

// MANTIS-NOTICE: path is a runtime variable — static scanner cannot resolve it.
// This endpoint will be marked confidence:"uncertain", confidenceReason:"MT-R003".
const PRODUCT_DETAIL_PATH = '/products/' + getDetailSegment();

// GET /api/products/<dynamic> — path determined at runtime, marked uncertain
router.get(PRODUCT_DETAIL_PATH, (req: Request, res: Response) => {
  res.json({});
});

export default router;
