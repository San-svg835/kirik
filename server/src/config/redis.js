import crypto from 'node:crypto';
import { createClient } from 'redis';

const CHANNEL_PREFIX = 'krikbuzz:events:';
const LEASE_PREFIX = 'krikbuzz:simulator:lease:';
const RENEW_LEASE_SCRIPT = `
  if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("pexpire", KEYS[1], ARGV[2])
  end
  return 0
`;
const RELEASE_LEASE_SCRIPT = `
  if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
  end
  return 0
`;

export function createRedisPubSub({
  redisUrl = process.env.REDIS_URL || '',
  instanceId = process.env.INSTANCE_ID || crypto.randomUUID(),
  channel = `${CHANNEL_PREFIX}all`,
  clientFactory = createClient,
} = {}) {
  let publisher = null;
  let subscriber = null;
  let connected = false;
  let closing = false;
  const remoteHandlers = new Set();
  const ownedLeases = new Map();

  async function connect() {
    if (!redisUrl) {
      return { connected: false, reason: 'REDIS_URL not configured' };
    }
    closing = false;

    try {
      publisher = clientFactory({
        url: redisUrl,
        socket: {
          connectTimeout: 1500,
          reconnectStrategy: (retries) => (closing ? false : Math.min(5000, Math.max(250, retries * 250))),
        },
      });
      subscriber = publisher.duplicate();

      publisher.on('ready', () => {
        connected = Boolean(publisher?.isOpen && subscriber?.isOpen);
      });
      subscriber.on('ready', () => {
        connected = Boolean(publisher?.isOpen && subscriber?.isOpen);
      });
      publisher.on('end', () => {
        connected = false;
      });
      subscriber.on('end', () => {
        connected = false;
      });
      publisher.on('error', (err) => {
        connected = false;
        console.error('[redis pub error]', err.message);
      });
      subscriber.on('error', (err) => {
        connected = false;
        console.error('[redis sub error]', err.message);
      });

      await publisher.connect();
      await subscriber.connect();

      await subscriber.subscribe(channel, (raw) => {
        let envelope;
        try {
          envelope = JSON.parse(raw);
        } catch {
          return;
        }
        // Prevent echo loops: ignore events published by this same instance
        if (!envelope || envelope.originInstanceId === instanceId) {
          return;
        }
        for (const handler of remoteHandlers) {
          try {
            handler(envelope.event);
          } catch (err) {
            console.error('[redis remote handler error]', err.message);
          }
        }
      });

      connected = true;
      return { connected: true, channel, instanceId };
    } catch (err) {
      connected = false;
      await close().catch(() => {});
      return { connected: false, reason: err.message };
    }
  }

  async function publish(event) {
    if (!connected || !publisher) return false;
    try {
      const envelope = JSON.stringify({
        originInstanceId: instanceId,
        sentAt: Date.now(),
        event,
      });
      await publisher.publish(channel, envelope);
      return true;
    } catch (err) {
      console.error('[redis publish error]', err.message);
      return false;
    }
  }

  async function acquireLease(resource, { leaseMs = 30000 } = {}) {
    const normalizedResource = String(resource || '').trim().toLowerCase();
    if (!normalizedResource) throw new Error('Lease resource is required');

    if (!redisUrl) {
      return {
        renew: async () => true,
        release: async () => {},
      };
    }
    if (!connected || !publisher) return null;

    const key = `${LEASE_PREFIX}${normalizedResource}`;
    const current = ownedLeases.get(key);
    if (current && (await current.renew())) return current;

    const token = `${instanceId}:${crypto.randomUUID()}`;
    try {
      const result = await publisher.set(key, token, { NX: true, PX: leaseMs });
      if (result !== 'OK') return null;
    } catch (err) {
      console.error(`[redis lease ${normalizedResource}] acquire failed:`, err.message);
      return null;
    }

    let held = true;
    const lease = {
      renew: async () => {
        if (!held || !connected || !publisher) return false;
        try {
          const renewed = await publisher.eval(RENEW_LEASE_SCRIPT, {
            keys: [key],
            arguments: [token, String(leaseMs)],
          });
          held = renewed === 1;
          if (!held) ownedLeases.delete(key);
          return held;
        } catch (err) {
          held = false;
          ownedLeases.delete(key);
          console.error(`[redis lease ${normalizedResource}] renewal failed:`, err.message);
          return false;
        }
      },
      release: async () => {
        if (!held) return;
        held = false;
        ownedLeases.delete(key);
        if (!connected || !publisher) return;
        try {
          await publisher.eval(RELEASE_LEASE_SCRIPT, {
            keys: [key],
            arguments: [token],
          });
        } catch (err) {
          console.error(`[redis lease ${normalizedResource}] release failed:`, err.message);
        }
      },
    };
    ownedLeases.set(key, lease);
    return lease;
  }

  function onRemoteEvent(handler) {
    remoteHandlers.add(handler);
    return () => remoteHandlers.delete(handler);
  }

  async function close() {
    closing = true;
    await Promise.all([...ownedLeases.values()].map((lease) => lease.release()));
    connected = false;
    const tasks = [];
    if (subscriber) {
      if (subscriber.isOpen) {
        tasks.push(
          subscriber
            .unsubscribe(channel)
            .catch(() => {})
            .finally(() => subscriber.quit().catch(() => {}))
        );
      } else {
        try {
          subscriber.disconnect?.();
        } catch {
          // ignore
        }
      }
    }
    if (publisher) {
      if (publisher.isOpen) {
        tasks.push(publisher.quit().catch(() => {}));
      } else {
        try {
          publisher.disconnect?.();
        } catch {
          // ignore
        }
      }
    }
    await Promise.all(tasks);
    publisher = null;
    subscriber = null;
  }

  return {
    instanceId,
    channel,
    connect,
    publish,
    acquireLease,
    onRemoteEvent,
    isConnected: () => connected,
    close,
  };
}
