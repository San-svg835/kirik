export function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(err, req, res, _next) {
  const status = err.status || err.statusCode || 500;
  const message = status >= 500 ? 'Internal server error' : err.message;
  if (status >= 500 && process.env.NODE_ENV !== 'test') {
    console.error('[server error]', err);
  }
  res.status(status).json({ error: message });
}
