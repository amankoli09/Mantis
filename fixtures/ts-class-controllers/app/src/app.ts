import express, { type Express } from 'express';
import { UserController } from './controllers/user.controller.js';
import { ItemController } from './controllers/item.controller.js';

export function createApp(): Express {
  const app = express();
  const router = express.Router();

  const userController = new UserController();
  const itemController = new ItemController();

  // 1. Direct class method handler reference
  router.get('/users', userController.list);

  // 2. Bound method handler
  router.get('/users/:id', userController.getById.bind(userController));

  // 3. Arrow property handler
  router.post('/users', userController.create);

  // 4. Register pattern on router
  itemController.register(router);

  // 5. Unresolvable dynamic DI handler (needs-runtime)
  const container = {
    get: (_token: string) => (_req: any, res: any) => res.send('dynamic'),
  };
  router.get('/dynamic', container.get('DynamicHandler'));

  app.use('/api', router);

  return app;
}
