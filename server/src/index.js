import http from 'node:http';
import { createApp } from './app.js';
import { assertRequiredEnv, env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';

async function start() {
  assertRequiredEnv(['MONGODB_URI', 'JWT_SECRET']);
  await connectDB(env.mongodbUri);

  const app = createApp();
  const server = http.createServer(app);

  server.listen(env.port, () => {
    console.log(`Krikbuzz Live server listening on http://localhost:${env.port}`);
  });

  const shutdown = async () => {
    console.log('Shutting down gracefully...');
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
