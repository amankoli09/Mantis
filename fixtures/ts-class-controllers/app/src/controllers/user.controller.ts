import type { Request, Response } from 'express';

export class UserController {
  list(req: Request, res: Response): void {
    res.json({ users: [] });
  }

  getById(req: Request<{ id: string }>, res: Response): void {
    const { id } = req.params;
    res.json({ id });
  }

  create = (req: Request, res: Response): void => {
    res.status(201).json({ created: true });
  };
}
