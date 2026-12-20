const test = require('node:test');
const assert = require('node:assert');
const { applyDiscount, calculateTax } = require('../src/services/pricing');

test('applies the WELCOME10 coupon', () => {
  assert.strictEqual(applyDiscount(1000, 'WELCOME10'), 100);
});

test('calculates 18% tax', () => {
  assert.strictEqual(calculateTax(1000), 180);
});
