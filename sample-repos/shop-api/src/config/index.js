const config = {
  port: Number(process.env.PORT) || 8080,
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
  tokenTtlSeconds: 60 * 60,
  taxRate: 0.18,
  freeShippingThreshold: 999,
};

module.exports = config;
