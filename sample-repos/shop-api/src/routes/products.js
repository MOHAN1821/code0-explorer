const express = require('express');
const productRepository = require('../repositories/productRepository');

const router = express.Router();

router.get('/', listProducts);
router.get('/:sku', getProduct);

async function listProducts(req, res) {
  res.json(await productRepository.findAll());
}

async function getProduct(req, res) {
  const product = await productRepository.findBySku(req.params.sku);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  return res.json(product);
}

module.exports = router;
