const express = require('express');
const { body, param, query } = require('express-validator');

const app = express();
app.use(express.json());

// 1. Array of express-validator middleware chains
app.post(
  '/signup',
  [
    body('email').isEmail(),
    body('password').isLength({ min: 8, max: 64 }),
    body('role').isIn(['admin', 'member']),
    body('age').optional().isInt({ min: 18, max: 120 }),
  ],
  (req, res) => {
    res.json({ ok: true });
  }
);

// 2. Individual middleware arguments with param, query, and custom validator
app.get(
  '/items/:id',
  param('id').isInt({ min: 1 }),
  query('search').optional().isString().isLength({ min: 2 }),
  query('customSort').custom((val) => val === 'asc'),
  (req, res) => {
    res.json({ item: req.params.id });
  }
);

module.exports = app;
