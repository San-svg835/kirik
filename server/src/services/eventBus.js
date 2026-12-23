const listeners = new Set();
let remotePublisher = null;

export function setRemotePublisher(fn) {
  remotePublisher = typeof fn === 'function' ? fn : null;
}

export function subscribeEvents(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

export function deliverLocalEvent(event) {
  for (const cb of listeners) {
    try {
      cb(event);
    } catch (err) {
      console.error('[eventBus listener error]', err.message);
    }
  }
}

export function publishEvent(event, options = {}) {
  deliverLocalEvent(event);
  if (!options.localOnly && remotePublisher) {
    Promise.resolve(remotePublisher(event)).catch((err) => {
      console.error('[eventBus remote publish error]', err.message);
    });
  }
}
