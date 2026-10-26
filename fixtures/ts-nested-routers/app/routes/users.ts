import express, { Request, Response } from 'express';
import adminRouter from './admin.js';

const router = express.Router();

// GET /api/users and POST /api/users — registered via router.route() chaining
router
  .route('/users')
  .get((req: Request, res: Response) => {
    res.json([]);
  })
  .post((req: Request, res: Response) => {
    const email = req.body.email;
    res.status(201).json({ email });
  });

// GET /api/users/:id — direct router.get() call
router.get('/users/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  res.json({ id });
});

// Mount admin sub-router inside usersRouter
router.use('/admin', adminRouter);

export default router;
