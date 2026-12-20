const express = require('express');
const { verifyToken, requireRole } = require('../middleware/auth');
const orderService = require('../services/orderService');

const router = express.Router();

router.post('/', verifyToken, createOrderHandler);
router.get('/:id', verifyToken, getOrderHandler);
router.post('/:id/cancel', verifyToken, cancelOrderHandler);
router.get('/', verifyToken, requireRole('admin'), listOrdersHandler);

/**
 * Creates an order for the authenticated user from the cart items in the request body.
 */
async function createOrderHandler(req, res) {
  try {
    const order = await orderService.createOrder(req.user.id, req.body.items, req.body.couponCode);
    res.status(201).json(order);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
}

async function getOrderHandler(req, res) {
  const order = await orderService.getOrder(req.params.id, req.user);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  return res.json(order);
}

async function cancelOrderHandler(req, res) {
  const order = await orderService.cancelOrder(req.params.id, req.user);
  res.json(order);
}

async function listOrdersHandler(req, res) {
  res.json(await orderService.listOrders());
}

module.exports = router;
