const productRepository = require('../repositories/productRepository');

/**
 * Decrements stock for each item. Throws a 409 error when any item is out of stock.
 */
async function reserveStock(items) {
  for (const item of items) {
    const product = await productRepository.findBySku(item.sku);
    if (!product || product.stock < item.quantity) {
      const err = new Error(`Insufficient stock for ${item.sku}`);
      err.status = 409;
      throw err;
    }
  }
  for (const item of items) {
    await productRepository.adjustStock(item.sku, -item.quantity);
  }
}

async function releaseStock(items) {
  for (const item of items) {
    await productRepository.adjustStock(item.sku, item.quantity);
  }
}

module.exports = { reserveStock, releaseStock };
