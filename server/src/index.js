import http from 'node:http';
import { createApp } from './app.js';
import { assertRequiredEnv, env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { ensureDemoMatch, onBallSimulated, startSimulatorLoop, stopAllSimulators } from './services/simulator.js';
import { createWsHub } from './services/wsHub.js';
import { subscribeEvents } from './services/eventBus.js';

async function start() {
  assertRequiredEnv(['MONGODB_URI', 'JWT_SECRET']);
  await connectDB(env.mongodbUri);

  // Ensure persistent demo match exists and resume simulator loop
  const demo = await ensureDemoMatch();
  const simulatorEnabled = process.env.SIMULATOR_ENABLED !== 'false';
  const intervalMs = Number(process.env.SIMULATOR_INTERVAL_MS) || 2500;
  if (simulatorEnabled && demo.simulatorEnabled) {
    startSimulatorLoop('demo', intervalMs);
    console.log(`Demo simulator resumed at seq=${demo.currentSeq}, cycleId=${demo.cycleId} (${intervalMs}ms/ball)`);
  }

  const app = createApp();
  const server = http.createServer(app);
  const wsHub = createWsHub(server, { path: '/ws' });

  const unsubscribeSim = onBallSimulated((event) => {
    if (event.matchId) {
      wsHub.broadcastToMatch(event.matchId, event);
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
    stopAllSimulators();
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
