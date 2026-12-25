import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-phase12';

const { createApp } = await import('../src/app.js');
const { Match } = await import('../src/models/Match.js');
const { Ball } = await import('../src/models/Ball.js');
const { buildMatchReview } = await import('../src/services/matchInsights.js');

const orig = {};
let app;

const sampleMatch = {
  matchId: 'demo',
  cycleId: 1,
  innings: 1,
  oversLimit: 20,
  format: 'T20',
  competition: 'Krikbuzz Demo',
  title: 'India vs Australia',
  statusText: 'IND 50/1 (5.0 ov)',
  teamA: { name: 'India', shortName: 'IND' },
  teamB: { name: 'Australia', shortName: 'AUS' },
  scores: [{ innings: 1, battingTeam: 'IND', bowlingTeam: 'AUS', runs: 50, wickets: 1, legalBalls: 30, overs: '5.0', runRate: 10 }],
};

before(() => {
  orig.matchFindOne = Match.findOne;
  orig.ballFind = Ball.find;

  Match.findOne = async (q) => (q.matchId === 'demo' ? sampleMatch : null);
  Ball.find = () => ({ sort: () => ({ lean: async () => [] }) });
  app = createApp();
});

after(() => {
  Match.findOne = orig.matchFindOne;
  Ball.find = orig.ballFind;
});

test('GET /api/matches/demo/insights labels estimates clearly and avoids claiming a trained model', async () => {
  const res = await request(app).get('/api/matches/demo/insights');
  assert.equal(res.status, 200);
  assert.equal(res.body.estimates.isEstimate, true);
  assert.match(res.body.estimates.label, /not a trained/i);
  assert.equal(res.body.estimates.projectedInningsTotal, 200);
  assert.equal(res.body.dls.available, false);
});

test('match review summarizes recorded innings and exact live chase requirements', () => {
  assert.equal(
    buildMatchReview(sampleMatch).summary,
    'IND are 50/1 after 5.0 overs, scoring at 10 runs per over.'
  );

  const chase = {
    ...sampleMatch,
    innings: 2,
    target: 181,
    scores: [
      sampleMatch.scores[0],
      {
        innings: 2,
        battingTeam: 'AUS',
        bowlingTeam: 'IND',
        runs: 170,
        wickets: 7,
        legalBalls: 114,
        overs: '19.0',
        runRate: 8.95,
      },
    ],
  };
  assert.match(buildMatchReview(chase).summary, /11 needed from 6 balls to reach 181/);
});

test('POST /api/matches/demo/dls refuses to invent a formula (501)', async () => {
  const res = await request(app).post('/api/matches/demo/dls').send({ target: 180 });
  assert.equal(res.status, 501);
  assert.equal(res.body.available, false);
  assert.match(res.body.error, /resource tables/i);
});
