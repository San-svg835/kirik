import http from 'node:http';
import { createApp } from './app.js';
import { assertRequiredEnv, env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createRedisPubSub } from './config/redis.js';
import {
  ensureDemoMatch,
  normalizeSimulationInterval,
  onBallSimulated,
  setSimulatorLeaseProvider,
  startSimulatorLoop,
  stopAllSimulators,
} from './services/simulator.js';
import { ensureDirectorySeeded } from './services/seedDirectory.js';
import { createWsHub } from './services/wsHub.js';
import { deliverLocalEvent, publishEvent, setRemotePublisher, subscribeEvents } from './services/eventBus.js';

async function start() {
  assertRequiredEnv(['MONGODB_URI', 'JWT_SECRET']);
  await connectDB(env.mongodbUri);

  // Connect optional Redis pub/sub for multi-instance scaling (G1)
  const redisBus = createRedisPubSub();
  const redisStatus = await redisBus.connect();
  setSimulatorLeaseProvider((matchId) => redisBus.acquireLease(`match:${matchId}`));
  if (redisStatus.connected) {
    setRemotePublisher((event) => redisBus.publish(event));
    redisBus.onRemoteEvent((event) => deliverLocalEvent(event));
    console.log(`Redis pub/sub connected (${redisStatus.channel}, instance=${redisStatus.instanceId})`);
  } else if (process.env.REDIS_URL) {
    console.warn(`Redis configured but unavailable (${redisStatus.reason}); simulator will wait for Redis lease`);
  } else {
    console.log(`Redis not configured (${redisStatus.reason}); running in single-instance mode`);
  }

  // Ensure both simultaneous live demo matches & directory records exist
  const demo1 = await ensureDemoMatch('demo');
  const demo2 = await ensureDemoMatch('demo-2');
  await ensureDirectorySeeded();
  const simulatorEnabled = process.env.SIMULATOR_ENABLED !== 'false';
  const defaultIntervalMs = normalizeSimulationInterval('demo', process.env.SIMULATOR_INTERVAL_MS, 2500);
  if (simulatorEnabled) {
    if (demo1.simulatorEnabled) {
      const demo1Interval = normalizeSimulationInterval('demo', demo1.simulationSpeedMs, defaultIntervalMs);
      if (demo1.simulationSpeedMs !== demo1Interval) {
        demo1.simulationSpeedMs = demo1Interval;
        await demo1.save();
      }
      startSimulatorLoop('demo', demo1Interval);
      console.log(`Simulator [demo] resumed at seq=${demo1.currentSeq}, cycleId=${demo1.cycleId} (${demo1Interval}ms)`);
    }
    if (demo2.simulatorEnabled) {
      const demo2Interval = normalizeSimulationInterval('demo-2', demo2.simulationSpeedMs, defaultIntervalMs);
      if (demo2.simulationSpeedMs !== demo2Interval) {
        demo2.simulationSpeedMs = demo2Interval;
        await demo2.save();
      }
      startSimulatorLoop('demo-2', demo2Interval);
      console.log(`Simulator [demo-2] resumed at seq=${demo2.currentSeq}, cycleId=${demo2.cycleId} (${demo2Interval}ms)`);
    }
  } else {
    console.log(`Demo simulators disabled on this instance (SIMULATOR_ENABLED=${process.env.SIMULATOR_ENABLED})`);
  }

  const app = createApp();
  const server = http.createServer(app);
  const wsHub = createWsHub(server, { path: '/ws' });

  // Publish simulator events locally AND to Redis so peer instances broadcast them
  const unsubscribeSim = onBallSimulated((event) => {
    if (event.matchId) {
      publishEvent(event);
    }
  });
  const unsubscribeBus = subscribeEvents((event) => {
    if (event.matchId) {
      wsHub.broadcastToMatch(event.matchId, event);
    }
  });

  server.listen(env.port, () => {
    console.log(`Krikbuzz Live server listening on http://localhost:${env.port} (WS at /ws)`);
  });

  const shutdown = async () => {
    console.log('Shutting down gracefully...');
    unsubscribeSim();
    unsubscribeBus();
    setRemotePublisher(null);
    await stopAllSimulators();
    await redisBus.close();
    await wsHub.close();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
