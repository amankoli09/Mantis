import express, { Request, Response } from 'express';
import {
  CreateUserBody,
  UserParams,
  UserQuery,
  UnsupportedBody,
  PartialItem,
  PickedItem,
  OmittedItem,
} from './types.js';

const app = express();
app.use(express.json());

// 1. Fully typed handler via Request generic
app.post(
  '/users/:id',
  (req: Request<UserParams, any, CreateUserBody, UserQuery>, res: Response) => {
    const id = req.params.id;
    const email = req.body.email;
    const bio = req.body.bio; // optional in type, but accessed in code
    const search = req.query.search;
    res.json({ id, email, bio, search });
  }
);

// 2. Disagreement: accessed field is missing from declared type
app.post(
  '/users/disagreement',
  (req: Request<{}, any, CreateUserBody, {}>, res: Response) => {
    const email = req.body.email;
    const secret = (req.body as any).unauthorizedSecretField;
    res.json({ email, secret });
  }
);

// 3. Unsupported complex type: conditional type triggers MT-T002
app.post(
  '/unsupported',
  (req: Request<{}, any, UnsupportedBody, {}>, res: Response) => {
    res.json({ ok: true });
  }
);

// 4. Type cast inside handler: req.body as PartialItem
app.patch('/items/cast', (req: Request, res: Response) => {
  const body = req.body as PartialItem;
  res.json(body);
});

// 5. Utility type Pick
app.post(
  '/items/picked',
  (req: Request<{}, any, PickedItem, {}>, res: Response) => {
    res.json(req.body);
  }
);

// 6. Utility type Omit
app.post(
  '/items/omitted',
  (req: Request<{}, any, OmittedItem, {}>, res: Response) => {
    res.json(req.body);
  }
);

export default app;
