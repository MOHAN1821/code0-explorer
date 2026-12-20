const products = new Map([
  ['TSHIRT-01', { sku: 'TSHIRT-01', name: 'Logo T-shirt', price: 499, stock: 120 }],
  ['MUG-02', { sku: 'MUG-02', name: 'Ceramic mug', price: 299, stock: 40 }],
  ['HOODIE-03', { sku: 'HOODIE-03', name: 'Zip hoodie', price: 1499, stock: 15 }],
]);

async function findAll() {
  return [...products.values()];
}

async function findBySku(sku) {
  return products.get(sku) || null;
}

async function adjustStock(sku, delta) {
  const product = products.get(sku);
  product.stock += delta;
  return product;
}

module.exports = { findAll, findBySku, adjustStock };
