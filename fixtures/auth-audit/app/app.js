'use strict';

const express = require('express');
const app = express();

const { verifyToken } = require('./middleware/auth');
const securedRouter = require('./routes/secured-sibling');
const unsecuredRouter = require('./routes/unsecured-sibling');

app.use(express.json());

// 1. Case: Standalone endpoints with no auth evidence found
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.post('/auth/login', (req, res) => {
  const { username, password } = req.body;
  res.json({ token: 'mock-jwt-token' });
});

// 2. Case: Route registered BEFORE app.use(verifyToken) in the same router/app (ordering pitfall)
app.post('/api/early-webhook', (req, res) => {
  const payload = req.body;
  res.status(202).json({ received: true });
});

// 3. Case: Sibling routers where one is protected and the other is mounted without auth middleware
app.use('/api/secured', securedRouter);
app.use('/api/unsecured', unsecuredRouter);

// App-level auth middleware
app.use(verifyToken);

// 4. Case: Protected routes registered AFTER app.use(verifyToken)
app.get('/api/profile', (req, res) => {
  res.json({ user: 'alice' });
});

app.put('/api/profile', (req, res) => {
  const profile = req.body;
  res.json({ profile });
});

module.exports = app;
