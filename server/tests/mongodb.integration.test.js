import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { Ball } from '../src/models/Ball.js';
import { Match } from '../src/models/Match.js';

const execFileAsync = promisify(execFile);
const testUri = process.env.MONGODB_TEST_URI;
const workerPath = fileURLToPath(new URL('./support/simulatorWorker.js', import.meta.url));

test(
  'MongoDB process restart preserves balls, score, and strict sequence continuation',
  { skip: !testUri },
  async () => {
    const databaseName = new URL(testUri).pathname.replace(/^\/+/, '').split('/')[0];
    if (!databaseName || !/(^|[_-])test$/i.test(databaseName)) {
      throw new Error('MONGODB_TEST_URI must target a dedicated database ending in "test"');
    }

    const connection = await mongoose
      .createConnection(testUri, { serverSelectionTimeoutMS: 5000 })
      .asPromise();
    const IntegrationMatch = connection.model('ReliabilityIntegrationMatch', Match.schema, 'matches');
    const IntegrationBall = connection.model('ReliabilityIntegrationBall', Ball.schema, 'balls');
    const matchId = `integration-${crypto.randomUUID()}`;

    try {
      await IntegrationMatch.create({
        matchId,
        title: 'Reliability process restart integration match',
        teamA: { name: 'India', shortName: 'IND' },
        teamB: { name: 'Australia', shortName: 'AUS' },
        status: 'live',
        isSampleData: true,
        cycleId: 1,
        currentSeq: 0,
        innings: 1,
        phase: 'playing',
        simulatorEnabled: true,
        scores: [
          {
            innings: 1,
            battingTeam: 'IND',
            bowlingTeam: 'AUS',
            runs: 0,
            wickets: 0,
            legalBalls: 0,
            overs: '0.0',
            runRate: 0,
          },
        ],
      });

      const runWorker = async () => {
        const { stdout } = await execFileAsync(process.execPath, [workerPath, matchId], {
          cwd: fileURLToPath(new URL('../', import.meta.url)),
          env: {
            ...process.env,
            MONGODB_TEST_URI: testUri,
            GEMINI_API_KEY: '',
          },
          windowsHide: true,
        });
        return JSON.parse(stdout.trim());
      };

      const firstProcess = await runWorker();
      const restartedProcess = await runWorker();
      const savedMatch = await IntegrationMatch.findOne({ matchId }).lean();
      const savedBalls = await IntegrationBall.find({ matchId }).sort({ seq: 1 }).lean();

      assert.equal(firstProcess.ballSeq, 1);
      assert.equal(restartedProcess.ballSeq, 2);
      assert.equal(restartedProcess.matchSeq, 2);
      assert.equal(savedMatch.currentSeq, 2);
      assert.equal(savedMatch.scores[0].runs, 2);
      assert.deepEqual(savedBalls.map((ball) => ball.seq), [1, 2]);
      assert.ok(savedBalls.every((ball) => ball.matchStateAfter.currentSeq === ball.seq));
    } finally {
      await IntegrationBall.deleteMany({ matchId });
      await IntegrationMatch.deleteOne({ matchId });
      await connection.close();
    }
  }
);
