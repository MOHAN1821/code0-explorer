const express = require('express');
const authService = require('../services/authService');

const router = express.Router();

router.post('/login', login);
router.post('/register', register);

/**
 * Exchanges email + password for a signed JWT.
 */
async function login(req, res) {
  const { email, password } = req.body;
  const result = await authService.loginUser(email, password);
  if (!result) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  return res.json(result);
}

async function register(req, res) {
  const user = await authService.registerUser(req.body);
  res.status(201).json(user);
}

module.exports = router;
