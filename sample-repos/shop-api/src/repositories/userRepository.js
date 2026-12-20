const users = new Map();
let nextId = 1;

async function findByEmail(email) {
  return [...users.values()].find((u) => u.email === email) || null;
}

async function create(user) {
  const id = String(nextId++);
  const stored = { id, ...user };
  users.set(id, stored);
  return stored;
}

module.exports = { findByEmail, create };
