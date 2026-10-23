'use strict';

const express = require('express');
const app = express();
app.use(express.json());

// 1. Matches spec cleanly
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// 2. Parameter mismatches:
// Code reads req.query.category.
// Spec requires 'filter' (MT-S004) and omits 'category' (MT-S005).
app.get('/api/items', (req, res) => {
  const category = req.query.category;
  res.json({ category });
});

// 3. Method mismatch:
// Code implements PATCH /api/users/:id.
// Spec defines PUT /api/users/{id} (MT-S003).
app.patch('/api/users/:id', (req, res) => {
  const { id } = req.params;
  res.json({ id, updated: true });
});

// 4. Auth mismatch:
// Spec declares security: [{ bearerAuth: [] }]
// Code has NO auth middleware or authorization check (MT-S006).
app.post('/api/articles', (req, res) => {
  res.status(201).json({ created: true });
});

// 5. Undocumented in spec:
// Code implements GET /api/internal/debug, but omitted from OpenAPI spec (MT-S001).
app.get('/api/internal/debug', (req, res) => {
  res.json({ debug: true });
});

// 6. Uncertain dynamic route:
// Code has dynamic expression. Mantis marks confidence: "uncertain".
// MUST NOT falsely trigger MT-S001 / MT-S002.
function getSegment() {
  return 'dynamic-path';
}
app.get('/api/dynamic/' + getSegment(), (req, res) => {
  res.json({ dynamic: true });
});

module.exports = app;
