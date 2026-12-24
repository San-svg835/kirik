import http from 'node:http';
import { createApp } from './app.js';
import { assertRequiredEnv, env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createRedisPubSub } from './config/redis.js';
import { ensureDemoMatch, onBallSimulated, startSimulatorLoop, stopAllSimulators } from './services/simulator.js';
import { ensureDirectorySeeded } from './services/seedDirectory.js';
import { createWsHub } from './services/wsHub.js';
import { deliverLocalEvent, publishEvent, setRemotePublisher, subscribeEvents } from './services/eventBus.js';

async function start() {
  assertRequiredEnv(['MONGODB_URI', 'JWT_SECRET']);
  await connectDB(env.mongodbUri);

  // Connect optional Redis pub/sub for multi-instance scaling (G1)
  const redisBus = createRedisPubSub();
  const redisStatus = await redisBus.connect();
  if (redisStatus.connected) {
    setRemotePublisher((event) => redisBus.publish(event));
    redisBus.onRemoteEvent((event) => deliverLocalEvent(event));
    console.log(`Redis pub/sub connected (${redisStatus.channel}, instance=${redisStatus.instanceId})`);
  } else {
    console.log(`Redis pub/sub inactive (${redisStatus.reason}); running in single-instance mode`);
  }

  // Ensure persistent demo match & directory records exist
  const demo = await ensureDemoMatch();
  await ensureDirectorySeeded();
  const simulatorEnabled = process.env.SIMULATOR_ENABLED !== 'false';
  const intervalMs = Number(process.env.SIMULATOR_INTERVAL_MS) || 2500;
  if (simulatorEnabled && demo.simulatorEnabled) {
    startSimulatorLoop('demo', intervalMs);
    console.log(`Demo simulator resumed at seq=${demo.currentSeq}, cycleId=${demo.cycleId} (${intervalMs}ms/ball)`);
  } else {
    console.log(`Demo simulator disabled on this instance (SIMULATOR_ENABLED=${process.env.SIMULATOR_ENABLED})`);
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
    stopAllSimulators();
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
