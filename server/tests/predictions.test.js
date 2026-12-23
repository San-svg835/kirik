import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import crypto from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-predictions';

const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/User.js');
const { Match } = await import('../src/models/Match.js');
const { Ball } = await import('../src/models/Ball.js');
const { Prediction } = await import('../src/models/Prediction.js');
const {
  bucketForRuns,
  calculatePredictionPoints,
  isOverLocked,
  scoreCompletedOver,
} = await import('../src/services/predictionEngine.js');

let app;
const users = new Map();
const matches = new Map();
const balls = [];
const predictions = [];
const orig = {};

function uniqueKey(p) {
  return `${p.userId}:${p.matchId}:${p.cycleId}:${p.innings}:${p.over}`;
}

before(() => {
  orig.userFindOne = User.findOne;
  orig.userFindById = User.findById;
  orig.userCreate = User.create;
  orig.matchFindOne = Match.findOne;
  orig.ballFindOne = Ball.findOne;
  orig.ballFind = Ball.find;
  orig.predCreate = Prediction.create;
  orig.predFind = Prediction.find;
  orig.predAggregate = Prediction.aggregate;

  User.findOne = (q) => {
    const u = [...users.values()].find((x) => x.email === q.email?.toLowerCase()) || null;
    const p = Promise.resolve(u);
    p.select = () => Promise.resolve(u);
    return p;
  };
  User.findById = async (id) => users.get(String(id)) || null;
  User.create = async (data) => {
    const u = {
      _id: crypto.randomBytes(12).toString('hex'),
      ...data,
      tokenVersion: 0,
      toSafeJSON() {
        return { id: this._id, name: this.name, email: this.email, role: this.role };
      },
    };
    users.set(u._id, u);
    return u;
  };

  Match.findOne = async (q) => matches.get(String(q.matchId).toLowerCase()) || null;
  Ball.findOne = (q) => ({
    lean: async () =>
      balls.find(
        (b) =>
          b.matchId === q.matchId &&
          b.cycleId === q.cycleId &&
          b.innings === q.innings &&
          b.over === q.over
      ) || null,
  });
  Ball.find = (q) => ({
    lean: async () =>
      balls.filter(
        (b) =>
          b.matchId === q.matchId &&
          b.cycleId === q.cycleId &&
          b.innings === q.innings &&
          b.over === q.over
      ),
  });

  Prediction.create = async (data) => {
    const key = uniqueKey(data);
    if (predictions.some((p) => uniqueKey(p) === key)) {
      const err = new Error('Duplicate prediction');
      err.code = 11000;
      throw err;
    }
    const doc = {
      _id: crypto.randomBytes(12).toString('hex'),
      ...data,
      actualRuns: null,
      points: null,
      status: 'pending',
      createdAt: new Date(),
      async save() {
        return this;
      },
    };
    predictions.push(doc);
    return doc;
  };

  Prediction.find = (q) => {
    const filtered = predictions.filter((p) => {
      for (const [k, v] of Object.entries(q)) {
        if (p[k] !== v) return false;
      }
      return true;
    });
    const result = Promise.resolve(filtered);
    result.sort = () => ({
      limit: () => ({
        lean: async () => [...filtered].reverse(),
      }),
    });
    return result;
  };

  Prediction.aggregate = async () => {
    const grouped = new Map();
    for (const p of predictions.filter((x) => x.status === 'scored')) {
      const cur = grouped.get(p.userId) || {
        _id: p.userId,
        userName: p.userName,
        totalPoints: 0,
        totalPredictions: 0,
        exactHits: 0,
        adjacentHits: 0,
      };
      cur.totalPoints += p.points;
      cur.totalPredictions += 1;
      if (p.points === 10) cur.exactHits += 1;
      if (p.points === 3) cur.adjacentHits += 1;
      grouped.set(p.userId, cur);
    }
    return [...grouped.values()].sort((a, b) => b.totalPoints - a.totalPoints);
  };

  app = createApp();
});

beforeEach(() => {
  users.clear();
  matches.clear();
  balls.length = 0;
  predictions.length = 0;

  matches.set('demo', {
    matchId: 'demo',
    cycleId: 1,
    innings: 1,
    phase: 'playing',
    oversLimit: 20,
    scores: [{ innings: 1, legalBalls: 0 }],
  });
});

after(() => {
  User.findOne = orig.userFindOne;
  User.findById = orig.userFindById;
  User.create = orig.userCreate;
  Match.findOne = orig.matchFindOne;
  Ball.findOne = orig.ballFindOne;
  Ball.find = orig.ballFind;
  Prediction.create = orig.predCreate;
  Prediction.find = orig.predFind;
  Prediction.aggregate = orig.predAggregate;
});

test('bucketForRuns and calculatePredictionPoints follow 10/3/0 rules', () => {
  assert.equal(bucketForRuns(0), '0-5');
  assert.equal(bucketForRuns(5), '0-5');
  assert.equal(bucketForRuns(6), '6-10');
  assert.equal(bucketForRuns(10), '6-10');
  assert.equal(bucketForRuns(11), '11+');

  assert.equal(calculatePredictionPoints('0-5', 4), 10);
  assert.equal(calculatePredictionPoints('6-10', 8), 10);
  assert.equal(calculatePredictionPoints('11+', 15), 10);

  assert.equal(calculatePredictionPoints('0-5', 7), 3);
  assert.equal(calculatePredictionPoints('6-10', 3), 3);
  assert.equal(calculatePredictionPoints('6-10', 12), 3);
  assert.equal(calculatePredictionPoints('11+', 9), 3);

  assert.equal(calculatePredictionPoints('0-5', 14), 0);
  assert.equal(calculatePredictionPoints('11+', 2), 0);
});

test('isOverLocked locks started and completed overs, allows upcoming overs', () => {
  const match = {
    innings: 1,
    phase: 'playing',
    oversLimit: 20,
    scores: [{ innings: 1, legalBalls: 7 }], // over 1, 1 ball bowled
  };

  assert.equal(isOverLocked({ match, targetInnings: 1, targetOver: 0 }).locked, true);
  assert.equal(isOverLocked({ match, targetInnings: 1, targetOver: 1 }).locked, true);
  assert.equal(isOverLocked({ match, targetInnings: 1, targetOver: 2 }).locked, false);
  assert.equal(isOverLocked({ match, targetInnings: 2, targetOver: 0 }).locked, false);
  assert.equal(isOverLocked({ match, targetInnings: 1, targetOver: 20 }).locked, true);
});

test('POST /api/matches/demo/predictions enforces auth, bucket validation, duplicate lock and scoring', async () => {
  const unauth = await request(app)
    .post('/api/matches/demo/predictions')
    .send({ innings: 1, over: 1, bucket: '6-10' });
  assert.equal(unauth.status, 401);

  const fanA = await request(app).post('/api/auth/signup').send({
    name: 'Alice',
    email: 'alice@example.com',
    password: 'Password123!',
  });
  const fanB = await request(app).post('/api/auth/signup').send({
    name: 'Bob',
    email: 'bob@example.com',
    password: 'Password123!',
  });

  const badBucket = await request(app)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanA.body.token}`)
    .send({ innings: 1, over: 0, bucket: '99+' });
  assert.equal(badBucket.status, 400);

  const okA = await request(app)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanA.body.token}`)
    .send({ innings: 1, over: 0, bucket: '6-10' });
  assert.equal(okA.status, 201);

  // Duplicate same user/cycle/innings/over => 409
  const dupA = await request(app)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanA.body.token}`)
    .send({ innings: 1, over: 0, bucket: '11+' });
  assert.equal(dupA.status, 409);

  // Fan B predicts adjacent bucket
  const okB = await request(app)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanB.body.token}`)
    .send({ innings: 1, over: 0, bucket: '11+' });
  assert.equal(okB.status, 201);

  // Over 0 starts => locked for new predictions
  balls.push({ matchId: 'demo', cycleId: 1, innings: 1, over: 0, runs: 8 });
  const locked = await request(app)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanA.body.token}`)
    .send({ innings: 1, over: 0, bucket: '0-5' });
  assert.equal(locked.status, 409);

  // Score completed over 0 (actualRuns = 8 => bucket '6-10')
  const scored = await scoreCompletedOver({ matchId: 'demo', cycleId: 1, innings: 1, over: 0 });
  assert.equal(scored.scored, 2);
  assert.equal(scored.actualRuns, 8);
  assert.equal(scored.bucket, '6-10');

  const lb = await request(app).get('/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  assert.equal(lb.body.leaderboard.length, 2);
  assert.equal(lb.body.leaderboard[0].name, 'Alice');
  assert.equal(lb.body.leaderboard[0].points, 10);
  assert.equal(lb.body.leaderboard[1].name, 'Bob');
  assert.equal(lb.body.leaderboard[1].points, 3);
});
