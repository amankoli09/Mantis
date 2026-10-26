import express from 'express';
import usersRouter from './routes/users.js';
import { itemsRouter } from './routes/items.js';
import * as ordersMod from './routes/orders.js';
import reexportRouter from './routes/reexport.js';
import sharedRouter from './routes/shared.js';

const app = express();

app.use('/users', usersRouter);
app.use('/items', itemsRouter);
app.use('/orders', ordersMod.ordersRouter);
app.use('/admin', reexportRouter);
app.use('/v1', sharedRouter);
app.use('/v2', sharedRouter);

export default app;
