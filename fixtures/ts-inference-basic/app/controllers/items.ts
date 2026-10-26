import type { Request, Response } from 'express';

export function listItems(req: Request, res: Response) {
  const limit = req.query.limit;
  res.json({ limit });
}
