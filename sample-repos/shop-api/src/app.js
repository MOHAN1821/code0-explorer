const express = require('express');
const { requestLogger } = require('./middleware/logger');
const authRouter = require('./routes/auth');
const ordersRouter = require('./routes/orders');
const productsRouter = require('./routes/products');

const app = express();

app.use(express.json());
app.use(requestLogger);

app.use('/api/auth', authRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/products', productsRouter);

app.get('/health', healthCheck);

/**
 * Liveness probe used by the load balancer.
 */
function healthCheck(req, res) {
  res.json({ status: 'ok', uptime: process.uptime() });
}

module.exports = app;
