const buckets = new Map();

export function createUserRateLimiter({ maxRequests = 5, windowMs = 10000 } = {}) {
  return (req, res, next) => {
    const key = req.user?._id ? String(req.user._id) : req.ip || 'anonymous';
    const now = Date.now();
    const cutoff = now - windowMs;

    const history = (buckets.get(key) || []).filter((ts) => ts > cutoff);

    if (history.length >= maxRequests) {
      const oldest = history[0];
      const retryAfterMs = Math.max(100, oldest + windowMs - now);
      res.setHeader('Retry-After', String(Math.ceil(retryAfterMs / 1000)));
      return res.status(429).json({
        error: `Rate limit exceeded: max ${maxRequests} messages per ${windowMs / 1000} seconds`,
        retryAfterMs,
      });
    }

    history.push(now);
    buckets.set(key, history);
    next();
  };
}

export function resetRateLimits() {
  buckets.clear();
}
