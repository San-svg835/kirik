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
const completedMatch = {
  ...sampleMatch,
  matchId: 'demo-completed',
  status: 'completed',
  phase: 'completed',
  statusText: 'IND finished on 5/1',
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

  Match.findOne = async (q) =>
    q.matchId === 'demo-completed'
      ? completedMatch
      : q.matchId === 'demo'
        ? sampleMatch
        : null;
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

test('completed summaries use recorded events and only stored Player of the Match awards', () => {
  const completed = buildScorecardAndAnalytics(
    { ...sampleMatch, status: 'completed', phase: 'completed', playerOfTheMatch: null },
    sampleBalls
  );
  const innings = completed.innings[0];

  assert.equal(completed.completedSummary.highlights.length, 3);
  assert.equal(completed.completedSummary.playerOfTheMatch, null);
  assert.equal(innings.fallOfWickets[0].batterOut, 'Rohit Sharma');
  assert.deepEqual(innings.fallOfWickets[0].dismissal, {
    kind: 'caught',
    bowler: 'Mitchell Starc',
    fielder: 'David Warner',
  });

  const awarded = buildScorecardAndAnalytics(
    {
      ...sampleMatch,
      status: 'completed',
      phase: 'completed',
      playerOfTheMatch: {
        name: 'Rohit Sharma',
        team: 'IND',
        contribution: 'Official award',
      },
    },
    sampleBalls
  );
  assert.equal(awarded.completedSummary.playerOfTheMatch.name, 'Rohit Sharma');
  assert.equal(awarded.completedSummary.playerOfTheMatch.contribution, 'Official award');

  const awardWithRecordedStats = buildScorecardAndAnalytics(
    {
      ...sampleMatch,
      status: 'completed',
      phase: 'completed',
      playerOfTheMatch: { name: 'Rohit Sharma', team: 'IND' },
    },
    sampleBalls
  );
  assert.match(
    awardWithRecordedStats.completedSummary.playerOfTheMatch.contribution,
    /4 off 2 balls/
  );
});

test('completed matches without ball events show only stored innings totals', () => {
  const completed = buildScorecardAndAnalytics(
    {
      ...sampleMatch,
      status: 'completed',
      phase: 'completed',
      statusText: 'Match completed',
      scores: [
        {
          innings: 1,
          battingTeam: 'IND',
          bowlingTeam: 'AUS',
          runs: 162,
          wickets: 5,
          legalBalls: 120,
          overs: '20.0',
          runRate: 8.1,
          extras: { wides: 3, noBalls: 0, byes: 2, legByes: 1, total: 6 },
        },
        {
          innings: 2,
          battingTeam: 'AUS',
          bowlingTeam: 'IND',
          runs: 148,
          wickets: 10,
          legalBalls: 116,
          overs: '19.2',
          runRate: 7.66,
          extras: { wides: 2, noBalls: 1, byes: 0, legByes: 0, total: 3 },
        },
      ],
    },
    []
  );

  assert.deepEqual(
    completed.innings.map((inn) => [inn.total.runs, inn.total.wickets, inn.total.overs]),
    [[162, 5, '20.0'], [148, 10, '19.2']]
  );
  assert.equal(completed.innings[0].batting.length, 0);
  assert.equal(completed.innings[0].overByOver.length, 0);
  assert.equal(completed.completedSummary.highlights.length, 0);
  assert.equal(completed.completedSummary.playerOfTheMatch, null);
});

test('completed matches without saved score data receive stable, labeled demo scorecards', () => {
  const emptyCompletedMatch = {
    ...sampleMatch,
    matchId: 'sample-empty-completed',
    status: 'completed',
    phase: 'completed',
    scores: [],
    statusText: 'Scheduled',
  };
  const first = buildScorecardAndAnalytics(emptyCompletedMatch, []);
  const second = buildScorecardAndAnalytics(emptyCompletedMatch, []);

  assert.equal(first.isGeneratedDemoData, true);
  assert.equal(first.completedSummary.isGeneratedDemoData, true);
  assert.equal(first.innings.length, 2);
  assert.ok(first.innings.every((inn) => inn.batting.length > 0 && inn.overByOver.length > 0));
  assert.ok(first.completedSummary.highlights.length > 0);
  assert.ok(first.completedSummary.playerOfTheMatch?.name);
  assert.deepEqual(
    first.innings.map((inn) => inn.total),
    second.innings.map((inn) => inn.total)
  );
  assert.equal(
    first.completedSummary.playerOfTheMatch.name,
    second.completedSummary.playerOfTheMatch.name
  );
});

test('live scorecards do not expose a completed-match summary', () => {
  const live = buildScorecardAndAnalytics(sampleMatch, sampleBalls);
  assert.equal(live.completedSummary, null);
});

test('GET /api/matches/demo/scorecard returns full scorecard payload', async () => {
  const res = await request(app).get('/api/matches/demo/scorecard');
  assert.equal(res.status, 200);
  assert.equal(res.body.scorecard.matchId, 'demo');
  assert.equal(res.body.scorecard.innings[0].total.runs, 5);
});

test('GET /api/matches/:id/scorecard returns recorded completed highlights', async () => {
  const res = await request(app).get('/api/matches/demo-completed/scorecard');
  assert.equal(res.status, 200);
  assert.equal(res.body.scorecard.completedSummary.resultText, 'IND finished on 5/1');
  assert.equal(res.body.scorecard.completedSummary.highlights.length, 3);
  assert.equal(res.body.scorecard.completedSummary.playerOfTheMatch, null);
});

test('completed sample fixtures get generated demo details when no score data exists', async () => {
  const res = await request(app).get('/api/matches/sample-ind-eng-t20-done/scorecard');
  assert.equal(res.status, 200);
  assert.equal(res.body.scorecard.isGeneratedDemoData, true);
  assert.equal(res.body.scorecard.innings.length, 2);
  assert.ok(res.body.scorecard.completedSummary.playerOfTheMatch.name);
  assert.equal(res.body.scorecard.completedSummary.isGeneratedDemoData, true);
});
