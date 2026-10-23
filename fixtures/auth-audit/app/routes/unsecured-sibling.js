'use strict';

const express = require('express');
const router = express.Router();

// Sibling router mounted WITHOUT auth middleware
router.get('/feed', (req, res) => {
  res.json({ feed: [] });
});

router.delete('/records/:id', (req, res) => {
  const id = req.params.id;
  res.status(204).end();
});

module.exports = router;
