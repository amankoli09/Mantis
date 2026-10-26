const express = require('express');
const Joi = require('joi');

const app = express();
app.use(express.json());

const userSchema = Joi.object({
  email: Joi.string().email().required(),
  age: Joi.number().min(18).max(120).default(25),
  role: Joi.string().valid('admin', 'member').required(),
  bio: Joi.string().min(10).max(500).optional(),
  tags: Joi.array().items(Joi.string()).min(1),
  patternCode: Joi.string().pattern(/^[A-Z]{3}-\d{3}$/),
});

const unsupportedSchema = Joi.object({
  customField: Joi.string().custom((val) => val),
});

function validateBody(schema) {
  return (req, res, next) => next();
}

// 1. Validated via middleware wrapper
app.post('/users', validateBody(userSchema), (req, res) => {
  res.json({ success: true });
});

// 2. Validated in-handler via schema.validate(req.body)
app.post('/accounts', (req, res) => {
  const accountSchema = Joi.object({
    username: Joi.string().min(3).max(30).required(),
    balance: Joi.number().min(0).required(),
    isVerified: Joi.boolean().default(false),
  });
  const { error, value } = accountSchema.validate(req.body);
  if (error) return res.status(400).json({ error: error.message });
  res.json(value);
});

// 3. Unsupported rule produces unknown
app.post('/unsupported', validateBody(unsupportedSchema), (req, res) => {
  res.json({ ok: true });
});

module.exports = app;
