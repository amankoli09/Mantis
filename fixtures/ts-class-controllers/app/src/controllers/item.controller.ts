import type { Request, Response, Router } from 'express';

export class ItemController {
  register(router: Router): void {
    router.get('/items', this.list.bind(this));
    router.post('/items', this.create.bind(this));
  }

  list(req: Request, res: Response): void {
    res.json({ items: [] });
  }

  create(req: Request, res: Response): void {
    res.status(201).json({ itemCreated: true });
  }
}
