import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-matches';

const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/User.js');
const { Match } = await import('../src/models/Match.js');
const { Ball } = await import('../src/models/Ball.js');
const {
  advanceMatchOnce,
  ensureDemoMatch,
  setSimulatorLeaseProvider,
} = await import('../src/services/simulator.js');

let app;
const memoryUsers = new Map();
const memoryMatches = new Map();
const memoryBalls = [];
const originals = {};

function wrapMatch(data) {
  const doc = {
    ...data,
    teamA: {
      ...data.teamA,
      playingXI: [...(data.teamA.playingXI || [])],
      substitutes: [...(data.teamA.substitutes || [])],
    },
    teamB: {
      ...data.teamB,
      playingXI: [...(data.teamB.playingXI || [])],
      substitutes: [...(data.teamB.substitutes || [])],
    },
    scores: data.scores ? data.scores.map((s) => ({ ...s, extras: { ...s.extras } })) : [],
    markModified() {},
    async save() {
      memoryMatches.set(this.matchId, this);
      return this;
    },
    toPublicJSON() {
      return {
        id: this.matchId,
        matchId: this.matchId,
        title: this.title,
        teamA: this.teamA,
        teamB: this.teamB,
        format: this.format,
        oversLimit: this.oversLimit,
        status: this.status,
        isDemo: this.isDemo,
        isSampleData: this.isSampleData,
        cycleId: this.cycleId,
        currentSeq: this.currentSeq,
        innings: this.innings,
        phase: this.phase,
        target: this.target,
        statusText: this.statusText,
        currentPlayers: this.currentPlayers,
        simulatorEnabled: this.simulatorEnabled,
        scores: this.scores,
      };
    },
  };
  return doc;
}

before(() => {
  originals.userFindOne = User.findOne;
  originals.userFindById = User.findById;
  originals.userCreate = User.create;
  originals.matchFind = Match.find;
  originals.matchFindOne = Match.findOne;
  originals.matchCreate = Match.create;
  originals.ballFind = Ball.find;
  originals.ballFindOne = Ball.findOne;
  originals.ballCreate = Ball.create;

  User.findOne = (q) => {
    const u = [...memoryUsers.values()].find((x) => x.email === q.email?.toLowerCase()) || null;
    const p = Promise.resolve(u);
    p.select = () => Promise.resolve(u);
    return p;
  };
  User.findById = async (id) => memoryUsers.get(String(id)) || null;
  User.create = async (data) => {
    const u = {
      _id: crypto.randomBytes(12).toString('hex'),
      ...data,
      tokenVersion: 0,
      toSafeJSON() {
        return { id: this._id, name: this.name, email: this.email, role: this.role };
      },
    };
    memoryUsers.set(u._id, u);
    return u;
  };

  Match.find = () => ({
    sort: async () => [...memoryMatches.values()],
  });
  Match.findOne = async (q) => memoryMatches.get(String(q.matchId).toLowerCase()) || null;
  Match.create = async (data) => {
    const m = wrapMatch(data);
    memoryMatches.set(m.matchId, m);
    return m;
  };

  Ball.find = (q) => {
    const minSeq = q.seq?.$gt ?? -1;
    const filtered = memoryBalls.filter((b) => {
      if (b.matchId !== q.matchId || b.seq <= minSeq) return false;
      if (q.cycleId !== undefined && b.cycleId !== q.cycleId) return false;
      if (q.innings !== undefined && b.innings !== q.innings) return false;
      return true;
    });
    return {
      sort() {
        return {
          lean: async () => [...filtered].sort((a, b) => a.seq - b.seq),
        };
      },
    };
  };
  Ball.findOne = (q) => ({
    sort(sortBy = {}) {
      return {
        lean: async () => {
          const list = memoryBalls.filter((b) => {
            if (b.matchId !== q.matchId) return false;
            if (q.seq?.$gt !== undefined && b.seq <= q.seq.$gt) return false;
            if (q.postProcessingPending === true && b.postProcessingPending !== true) return false;
            return true;
          });
          const direction = sortBy.seq === -1 ? -1 : 1;
          list.sort((a, b) => direction * (a.seq - b.seq));
          return list[0] || null;
        },
      };
    },
  });
  Ball.create = async (data) => {
    const b = { ...data, createdAt: new Date() };
    memoryBalls.push(b);
    return b;
  };

  app = createApp();
});

beforeEach(async () => {
  memoryUsers.clear();
  memoryMatches.clear();
  memoryBalls.length = 0;
  await ensureDemoMatch();
});

after(() => {
  User.findOne = originals.userFindOne;
  User.findById = originals.userFindById;
  User.create = originals.userCreate;
  Match.find = originals.matchFind;
  Match.findOne = originals.matchFindOne;
  Match.create = originals.matchCreate;
  Ball.find = originals.ballFind;
  Ball.findOne = originals.ballFindOne;
  Ball.create = originals.ballCreate;
});

test('GET /api/matches includes demo match', async () => {
  const res = await request(app).get('/api/matches');
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body.matches));
  assert.equal(res.body.matches[0].id, 'demo');
  assert.equal(res.body.matches[0].cycleId, 1);
  assert.equal(res.body.matches[0].teamA.playingXI.length, 11);
  assert.equal(res.body.matches[0].teamB.playingXI.length, 11);
  assert.deepEqual(res.body.matches[0].teamA.substitutes, []);
  assert.deepEqual(res.body.matches[0].teamB.substitutes, []);
});

test('POST /api/matches/demo/simulate enforces admin role and returns sequential balls', async () => {
  const unauth = await request(app).post('/api/matches/demo/simulate');
  assert.equal(unauth.status, 401);

  const fanSignup = await request(app).post('/api/auth/signup').send({
    name: 'Fan User',
    email: 'fan2@example.com',
    password: 'Password123!',
  });
  const fanAttempt = await request(app)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${fanSignup.body.token}`);
  assert.equal(fanAttempt.status, 403);

  const hash = await bcrypt.hash('AdminPass123!', 10);
  await User.create({ name: 'Admin', email: 'adm@example.com', passwordHash: hash, role: 'admin' });
  const adminLogin = await request(app).post('/api/auth/login').send({
    email: 'adm@example.com',
    password: 'AdminPass123!',
  });

  const step1 = await request(app)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${adminLogin.body.token}`);
  assert.equal(step1.status, 200);
  assert.equal(step1.body.ball.seq, 1);

  const step2 = await request(app)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${adminLogin.body.token}`);
  assert.equal(step2.status, 200);
  assert.equal(step2.body.ball.seq, 2);

  const ballsRes = await request(app).get('/api/matches/demo/balls?since=1');
  assert.equal(ballsRes.status, 200);
  assert.equal(ballsRes.body.balls.length, 1);
  assert.equal(ballsRes.body.balls[0].seq, 2);
  assert.equal(typeof ballsRes.body.balls[0].batterRuns, 'number');
  assert.ok(Array.isArray(ballsRes.body.balls[0].batterMilestones));
  assert.equal(ballsRes.body.balls[0].ball, ballsRes.body.balls[0].ballInOver);
  assert.equal(ballsRes.body.balls[0].totalRuns, ballsRes.body.balls[0].runs);
});

test('ensureDemoMatch backfills the recorded 11-player lineups', async () => {
  const match = memoryMatches.get('demo');
  match.teamA.playingXI = [];
  match.teamB.playingXI = [];

  await ensureDemoMatch('demo');

  assert.equal(match.teamA.playingXI.length, 11);
  assert.equal(match.teamB.playingXI.length, 11);
});

test('live match publishes the current striker, non-striker, and bowler from simulator state', async () => {
  const match = memoryMatches.get('demo');
  assert.deepEqual(match.currentPlayers, {
    striker: 'Rohit Sharma',
    nonStriker: 'Yashasvi Jaiswal',
    bowler: 'Mitchell Starc',
  });

  const result = await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 1, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
  });

  assert.deepEqual(result.ball.currentPlayers, {
    striker: 'Yashasvi Jaiswal',
    nonStriker: 'Rohit Sharma',
    bowler: 'Mitchell Starc',
  });
  assert.deepEqual(result.match.currentPlayers, result.ball.currentPlayers);
});

test('simulator retries a ball persistence failure without advancing the stored match', async () => {
  const originalCreate = Ball.create;
  const originalFindOne = Match.findOne;
  let failOnce = true;
  Match.findOne = async ({ matchId }) => {
    const stored = memoryMatches.get(matchId);
    return stored
      ? wrapMatch({
          ...stored,
          scores: stored.scores.map((score) => ({ ...score, extras: { ...score.extras } })),
          currentPlayers: { ...stored.currentPlayers },
        })
      : null;
  };
  Ball.create = async (...args) => {
    if (failOnce) {
      failOnce = false;
      throw new Error('injected ball persistence failure');
    }
    return originalCreate(...args);
  };

  try {
    await assert.rejects(advanceMatchOnce('demo'), /injected ball persistence failure/);
    assert.equal(memoryMatches.get('demo').currentSeq, 0);

    const result = await advanceMatchOnce('demo');
    assert.equal(result.ball.seq, 1);
    assert.equal(memoryMatches.get('demo').currentSeq, 1);
  } finally {
    Ball.create = originalCreate;
    Match.findOne = originalFindOne;
  }
});

test('manual simulation fails closed when configured ownership is unavailable', async () => {
  setSimulatorLeaseProvider(async () => null);
  try {
    await assert.rejects(
      advanceMatchOnce('demo'),
      (error) => error.status === 503 && /lease/.test(error.message)
    );
    assert.equal(memoryMatches.get('demo').currentSeq, 0);
    assert.equal(memoryBalls.length, 0);
  } finally {
    setSimulatorLeaseProvider(null);
  }
});

test('simulator recovers a persisted ball when saving its match state fails', async () => {
  const originalFindOne = Match.findOne;
  const persistedMatch = memoryMatches.get('demo');
  let failInitialSave = true;
  Match.findOne = async ({ matchId }) => {
    const stored = memoryMatches.get(matchId);
    if (!stored) return null;
    const fresh = wrapMatch({
      ...stored,
      scores: stored.scores.map((score) => ({ ...score, extras: { ...score.extras } })),
      currentPlayers: { ...stored.currentPlayers },
      batterScores: [...(stored.batterScores || [])],
    });
    if (failInitialSave) {
      fresh.save = async () => {
        failInitialSave = false;
        throw new Error('injected match persistence failure');
      };
    }
    return fresh;
  };

  try {
    await assert.rejects(advanceMatchOnce('demo'), /injected match persistence failure/);
    assert.equal(memoryBalls.length, 1);
    assert.equal(persistedMatch.currentSeq, 0);
    assert.equal(memoryBalls[0].matchStateAfter.currentSeq, 1);

    const recovered = await advanceMatchOnce('demo');
    assert.equal(recovered.ball.seq, 2);
    assert.equal(memoryMatches.get('demo').currentSeq, 2);
  } finally {
    Match.findOne = originalFindOne;
  }
});

test('simulator never resets seq across cycle restarts', async () => {
  const match = memoryMatches.get('demo');
  match.phase = 'completed';
  match.cycleId = 1;
  match.currentSeq = 240;

  const { ball, match: updated } = await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 4, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
  });

  assert.equal(updated.cycleId, 2);
  assert.equal(updated.innings, 1);
  assert.equal(ball.seq, 241);
  assert.equal(ball.cycleId, 2);
});

test('simulator records batter runs and the 50 and 100 run milestones', async () => {
  const match = memoryMatches.get('demo');
  match.batterScoreCycleId = match.cycleId;
  match.batterScoreInnings = match.innings;
  match.batterScores = [{ batter: 'Rohit Sharma', runs: 49 }];

  const fifty = await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 4, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
  });
  assert.equal(fifty.ball.batterRuns, 53);
  assert.deepEqual(fifty.ball.batterMilestones, [50]);

  match.batterScores[0].runs = 99;
  const hundred = await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 1, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
  });
  assert.equal(hundred.ball.batterRuns, 100);
  assert.deepEqual(hundred.ball.batterMilestones, [100]);
});
