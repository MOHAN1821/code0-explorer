const orderRepository = require('../repositories/orderRepository');
const inventoryService = require('./inventoryService');
const pricing = require('./pricing');
const { validateOrderItems } = require('../utils/validation');
const { sendOrderConfirmation } = require('../notifications/email');

/**
 * Validates the cart, prices it, reserves stock, persists the order
 * and sends a confirmation email.
 */
async function createOrder(userId, items, couponCode) {
  validateOrderItems(items);
  const totals = await pricing.calculateTotal(items, couponCode);
  await inventoryService.reserveStock(items);
  const order = await orderRepository.save({
    userId,
    items,
    totals,
    status: 'placed',
    createdAt: new Date().toISOString(),
  });
  await sendOrderConfirmation(userId, order);
  return order;
}

async function getOrder(orderId, user) {
  const order = await orderRepository.findById(orderId);
  if (!order) return null;
  if (order.userId !== user.id && user.role !== 'admin') return null;
  return order;
}

/**
 * Cancels a placed order and releases its reserved stock.
 */
async function cancelOrder(orderId, user) {
  const order = await getOrder(orderId, user);
  if (!order) {
    const err = new Error('Order not found');
    err.status = 404;
    throw err;
  }
  if (order.status !== 'placed') {
    const err = new Error('Only placed orders can be cancelled');
    err.status = 409;
    throw err;
  }
  await inventoryService.releaseStock(order.items);
  return orderRepository.updateStatus(orderId, 'cancelled');
}

async function listOrders() {
  return orderRepository.findAll();
}

module.exports = { createOrder, getOrder, cancelOrder, listOrders };
