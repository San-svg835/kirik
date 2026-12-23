import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-phase10';

const { createApp } = await import('../src/app.js');
const { Match } = await import('../src/models/Match.js');
const { Ball } = await import('../src/models/Ball.js');
const { buildScorecardAndAnalytics } = await import('../src/services/scorecard.js');

const orig = {};
let app;

const sampleMatch = {
  matchId: 'demo',
  cycleId: 1,
  title: 'India vs Australia',
  teamA: { name: 'India', shortName: 'IND' },
  teamB: { name: 'Australia', shortName: 'AUS' },
  scores: [{ innings: 1, battingTeam: 'IND', bowlingTeam: 'AUS' }],
};

const sampleBalls = [
  {
    seq: 1,
    cycleId: 1,
    innings: 1,
    over: 0,
    ballInOver: 1,
    isLegal: true,
    batter: 'Rohit Sharma',
    bowler: 'Mitchell Starc',
    runs: 4,
    runsOffBat: 4,
    extras: { type: 'none', runs: 0 },
    isWicket: false,
  },
  {
    seq: 2,
    cycleId: 1,
    innings: 1,
    over: 0,
    ballInOver: 1,
    isLegal: false,
    batter: 'Rohit Sharma',
    bowler: 'Mitchell Starc',
    runs: 1,
    runsOffBat: 0,
    extras: { type: 'wide', runs: 1 },
    isWicket: false,
  },
  {
    seq: 3,
    cycleId: 1,
    innings: 1,
    over: 0,
    ballInOver: 2,
    isLegal: true,
    batter: 'Rohit Sharma',
    bowler: 'Mitchell Starc',
    runs: 0,
    runsOffBat: 0,
    extras: { type: 'none', runs: 0 },
    isWicket: true,
    wicket: { kind: 'caught', batterOut: 'Rohit Sharma', fielder: 'David Warner' },
  },
];

before(() => {
  orig.matchFindOne = Match.findOne;
  orig.ballFind = Ball.find;

  Match.findOne = async (q) => (q.matchId === 'demo' ? sampleMatch : null);
  Ball.find = () => ({
    sort() {
      return {
        lean: async () => sampleBalls,
      };
    },
  });
  app = createApp();
});

after(() => {
  Match.findOne = orig.matchFindOne;
  Ball.find = orig.ballFind;
});

test('buildScorecardAndAnalytics computes batting, bowling, dismissal, partnership, FoW, and location flags', () => {
  const sc = buildScorecardAndAnalytics(sampleMatch, sampleBalls);
  assert.equal(sc.innings.length, 1);

  const inn1 = sc.innings[0];
  assert.equal(inn1.total.runs, 5);
  assert.equal(inn1.total.wickets, 1);
  assert.equal(inn1.total.overs, '0.2');
  assert.equal(inn1.total.extras.wides, 1);

  assert.equal(inn1.batting[0].name, 'Rohit Sharma');
  assert.equal(inn1.batting[0].runs, 4);
  assert.equal(inn1.batting[0].balls, 2); // wide does not count as ball faced
  assert.equal(inn1.batting[0].dismissalText, 'c David Warner b Mitchell Starc');

  assert.equal(inn1.bowling[0].name, 'Mitchell Starc');
  assert.equal(inn1.bowling[0].wickets, 1);
  assert.equal(inn1.bowling[0].runsConceded, 5);
  assert.equal(inn1.bowling[0].wides, 1);

  assert.equal(inn1.partnerships.length, 1);
  assert.equal(inn1.fallOfWickets.length, 1);
  assert.equal(inn1.overByOver.length, 1);
  assert.equal(inn1.runRateSeries.length, 1);
  assert.equal(inn1.wormSeries.length, 1);

  // No coordinates stored => strictly false
  assert.equal(inn1.locationData.hasWagonWheelData, false);
  assert.equal(inn1.locationData.hasPitchMapData, false);
});

test('GET /api/matches/demo/scorecard returns full scorecard payload', async () => {
  const res = await request(app).get('/api/matches/demo/scorecard');
  assert.equal(res.status, 200);
  assert.equal(res.body.scorecard.matchId, 'demo');
  assert.equal(res.body.scorecard.innings[0].total.runs, 5);
});
