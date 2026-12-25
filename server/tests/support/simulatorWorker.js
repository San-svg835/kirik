import { connectDB, disconnectDB } from '../../src/config/db.js';
import { advanceMatchOnce } from '../../src/services/simulator.js';

const matchId = process.argv[2];

try {
  if (!process.env.MONGODB_TEST_URI || !matchId) {
    throw new Error('MONGODB_TEST_URI and a match id are required');
  }

  await connectDB(process.env.MONGODB_TEST_URI);
  const result = await advanceMatchOnce(matchId, {
    outcome: {
      runsOffBat: 1,
      extras: { type: 'none', runs: 0 },
      isWicket: false,
      wicketKind: null,
    },
    commentaryAiFn: async () => {
      throw new Error('Provider disabled for integration test');
    },
  });
  process.stdout.write(
    JSON.stringify({
      ballSeq: result.ball.seq,
      matchSeq: result.match.currentSeq,
    })
  );
} catch (error) {
  console.error('MongoDB simulator worker failed:', error.message);
  process.exitCode = 1;
} finally {
  await disconnectDB();
}
