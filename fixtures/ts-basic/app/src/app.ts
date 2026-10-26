import express, { type Request, type Response } from 'express';
import type { User, CreateUserBody } from './types.js';

const app = express();
app.use(express.json());

// GET /health
app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

// GET /users
app.get('/users', (_req: Request, res: Response) => {
  const users: User[] = [];
  res.json(users);
});

// GET /users/:id
app.get('/users/:id', (req: Request<{ id: string }>, res: Response) => {
  const id = req.params.id;
  res.json({ id });
});

// POST /users
app.post('/users', (req: Request<unknown, unknown, CreateUserBody>, res: Response) => {
  const email = req.body.email;
  res.status(201).json({ email });
});

// DELETE /users/:id
app.delete('/users/:id', (req: Request<{ id: string }>, res: Response) => {
  const id = req.params.id;
  res.status(204).send();
});

export default app;
