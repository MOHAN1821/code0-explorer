/**
 * Logs method, path and response time for every request.
 */
function requestLogger(req, res, next) {
  const started = Date.now();
  res.on('finish', () => {
    console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - started}ms`);
  });
  next();
}

module.exports = { requestLogger };
