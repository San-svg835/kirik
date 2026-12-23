const listeners = new Set();

export function subscribeEvents(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

export function publishEvent(event) {
  for (const cb of listeners) {
    try {
      cb(event);
    } catch (err) {
      console.error('[eventBus listener error]', err.message);
    }
  }
}
