import express from 'express';
// Import routers using path alias @/routes which resolves via tsconfig paths to src/routes/index.ts
import { usersRouter, itemsRouter } from '@/routes/index.js';

const app = express();
app.use(express.json());

app.use('/users', usersRouter);
app.use('/items', itemsRouter);

export default app;
