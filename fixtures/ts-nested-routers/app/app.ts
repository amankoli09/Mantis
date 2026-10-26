import express from 'express';
import usersRouter from './routes/users.js';
import productsRouter from './routes/products.js';

const app = express();

app.use(express.json());

// Mount both routers under the /api prefix
app.use('/api', usersRouter);
app.use('/api', productsRouter);

export default app;
