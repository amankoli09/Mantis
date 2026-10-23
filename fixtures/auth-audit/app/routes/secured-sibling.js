'use strict';

const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middleware/auth');

// Sibling router protected with router.use(verifyToken)
router.use(verifyToken);

router.get('/items', (req, res) => {
  res.json({ items: [] });
});

router.post('/items', (req, res) => {
  const item = req.body;
  res.status(201).json({ item });
});

module.exports = router;
