/**
 * Ensures the cart is a non-empty array of { sku, quantity } with positive integer quantities.
 */
function validateOrderItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw badRequest('Order must contain at least one item');
  }
  for (const item of items) {
    if (!item.sku || !Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw badRequest(`Invalid item: ${JSON.stringify(item)}`);
    }
  }
}

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

module.exports = { validateOrderItems };
