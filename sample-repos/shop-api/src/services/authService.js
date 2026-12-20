const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config');
const userRepository = require('../repositories/userRepository');

/**
 * Checks credentials and returns a signed token plus the public user profile, or null.
 */
async function loginUser(email, password) {
  const user = await userRepository.findByEmail(email);
  if (!user) return null;
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return null;
  return { token: issueToken(user), user: { id: user.id, email: user.email, role: user.role } };
}

async function registerUser({ email, password }) {
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await userRepository.create({ email, passwordHash, role: 'customer' });
  return { id: user.id, email: user.email };
}

function issueToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, config.jwtSecret, { expiresIn: config.tokenTtlSeconds });
}

module.exports = { loginUser, registerUser, issueToken };
