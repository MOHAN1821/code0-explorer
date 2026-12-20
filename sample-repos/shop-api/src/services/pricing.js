const config = require('../config');
const productRepository = require('../repositories/productRepository');

const COUPONS = { WELCOME10: 0.1, FESTIVE20: 0.2 };

/**
 * Computes subtotal, discount, tax and shipping for a list of cart items.
 */
async function calculateTotal(items, couponCode) {
  let subtotal = 0;
  for (const item of items) {
    const product = await productRepository.findBySku(item.sku);
    subtotal += product.price * item.quantity;
  }
  const discount = applyDiscount(subtotal, couponCode);
  const taxable = subtotal - discount;
  const tax = calculateTax(taxable);
  const shipping = taxable >= config.freeShippingThreshold ? 0 : 49;
  return { subtotal, discount, tax, shipping, total: taxable + tax + shipping };
}

function applyDiscount(subtotal, couponCode) {
  const rate = COUPONS[couponCode] || 0;
  return Math.round(subtotal * rate);
}

function calculateTax(amount) {
  return Math.round(amount * config.taxRate);
}

module.exports = { calculateTotal, applyDiscount, calculateTax };
