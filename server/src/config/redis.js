import crypto from 'node:crypto';
import { createClient } from 'redis';

const CHANNEL_PREFIX = 'krikbuzz:events:';

export function createRedisPubSub({
  redisUrl = process.env.REDIS_URL || '',
  instanceId = process.env.INSTANCE_ID || crypto.randomUUID(),
  channel = `${CHANNEL_PREFIX}all`,
  clientFactory = createClient,
} = {}) {
  let publisher = null;
  let subscriber = null;
  let connected = false;
  const remoteHandlers = new Set();

  async function connect() {
    if (!redisUrl) {
      return { connected: false, reason: 'REDIS_URL not configured' };
    }

    try {
      publisher = clientFactory({
        url: redisUrl,
        socket: {
          connectTimeout: 1500,
          reconnectStrategy: false,
        },
      });
      subscriber = publisher.duplicate();

      publisher.on('error', (err) => {
        console.error('[redis pub error]', err.message);
      });
      subscriber.on('error', (err) => {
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

  function onRemoteEvent(handler) {
    remoteHandlers.add(handler);
    return () => remoteHandlers.delete(handler);
  }

  async function close() {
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
    onRemoteEvent,
    isConnected: () => connected,
    close,
  };
}
