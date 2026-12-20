// In-memory persistence. Swap for a real database in production.
const orders = new Map();
let nextId = 1;

async function save(order) {
  const id = String(nextId++);
  const stored = { id, ...order };
  orders.set(id, stored);
  return stored;
}

async function findById(id) {
  return orders.get(id) || null;
}

async function updateStatus(id, status) {
  const order = orders.get(id);
  order.status = status;
  return order;
}

async function findAll() {
  return [...orders.values()];
}

module.exports = { save, findById, updateStatus, findAll };
