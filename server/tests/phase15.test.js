import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-phase15';

const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/User.js');
const { Match } = await import('../src/models/Match.js');
const { Ball } = await import('../src/models/Ball.js');
const { Poll } = await import('../src/models/Poll.js');
const {
  ensureDemoMatch,
  advanceMatchOnce,
  startSimulatorLoop,
  stopSimulatorLoop,
  isSimulatorRunning,
} = await import('../src/services/simulator.js');

let app;
const users = new Map();
const matches = new Map();
const balls = [];
const polls = new Map();
const orig = {};

function wrapMatch(data) {
  const m = {
    _id: data._id || crypto.randomBytes(12).toString('hex'),
    ...data,
    innings: data.innings || [],
    currentSeq: data.currentSeq || 0,
    cycleId: data.cycleId || 1,
    markModified() {},
    async save() {
      matches.set(this.matchId, this);
      return this;
    },
    toPublicJSON() {
      return {
        id: this.matchId,
        matchId: this.matchId,
        title: this.title,
        shortTitle: this.shortTitle,
        format: this.format,
        status: this.status,
        teamA: this.teamA,
        teamB: this.teamB,
        currentInnings: this.currentInnings,
        currentSeq: this.currentSeq,
        cycleId: this.cycleId,
        simulatorEnabled: this.simulatorEnabled,
        innings: this.innings,
      };
    },
  };
  return m;
}

before(() => {
  orig.userFindOne = User.findOne;
  orig.userFindById = User.findById;
  orig.userCreate = User.create;
  orig.matchFindOne = Match.findOne;
  orig.matchCreate = Match.create;
  orig.ballFind = Ball.find;
  orig.ballFindOne = Ball.findOne;
  orig.ballUpdateOne = Ball.updateOne;
  orig.ballCreate = Ball.create;
  orig.pollCreate = Poll.create;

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

  Match.findOne = async (q) => matches.get(q.matchId) || null;
  Match.create = async (data) => {
    const m = wrapMatch(data);
    matches.set(m.matchId, m);
    return m;
  };

  Ball.find = (q) => {
    const filtered = balls.filter((ball) => {
      if (ball.matchId !== q.matchId) return false;
      if (q.cycleId !== undefined && ball.cycleId !== q.cycleId) return false;
      if (q.innings !== undefined && ball.innings !== q.innings) return false;
      return true;
    });
    return {
      sort() {
        return { lean: async () => [...filtered].sort((a, b) => a.seq - b.seq) };
      },
    };
  };
  Ball.findOne = (q) => ({
    sort(sortBy = {}) {
      return {
        lean: async () => {
          const direction = sortBy.seq === -1 ? -1 : 1;
          return balls
            .filter((ball) => {
              if (ball.matchId !== q.matchId) return false;
              if (q.seq?.$gt !== undefined && ball.seq <= q.seq.$gt) return false;
              if (q.postProcessingPending === true && ball.postProcessingPending !== true) return false;
              return true;
            })
            .sort((a, b) => direction * (a.seq - b.seq))[0] || null;
        },
      };
    },
  });
  Ball.create = async (data) => {
    const b = {
      _id: crypto.randomBytes(12).toString('hex'),
      ...data,
      toPublicJSON() {
        return { ...this, id: this._id };
      },
    };
    balls.push(b);
    return b;
  };
  Ball.updateOne = async (filter, update) => {
    const ball = balls.find((entry) => entry.matchId === filter.matchId && entry.seq === filter.seq);
    if (ball && update?.$set) Object.assign(ball, update.$set);
    return { matchedCount: ball ? 1 : 0 };
  };

  Poll.create = async (data) => {
    const p = {
      _id: crypto.randomBytes(12).toString('hex'),
      ...data,
      createdAt: new Date(),
      toPublicJSON() {
        return {
          id: this._id,
          matchId: this.matchId,
          question: this.question,
          options: this.options,
          totalVotes: this.totalVotes,
          closesAt: this.closesAt,
          closed: this.closed,
        };
      },
    };
    polls.set(p._id, p);
    return p;
  };

  app = createApp();
});

after(() => {
  stopSimulatorLoop('demo');
  stopSimulatorLoop('demo-2');
  User.findOne = orig.userFindOne;
  User.findById = orig.userFindById;
  User.create = orig.userCreate;
  Match.findOne = orig.matchFindOne;
  Match.create = orig.matchCreate;
  Ball.find = orig.ballFind;
  Ball.findOne = orig.ballFindOne;
  Ball.updateOne = orig.ballUpdateOne;
  Ball.create = orig.ballCreate;
  Poll.create = orig.pollCreate;
});

beforeEach(() => {
  stopSimulatorLoop('demo');
  stopSimulatorLoop('demo-2');
  users.clear();
  matches.clear();
  balls.length = 0;
  polls.clear();
});

test('Two simultaneous match simulations run independently with separate seq and state', async () => {
  const m1 = await ensureDemoMatch('demo');
  const m2 = await ensureDemoMatch('demo-2');

  assert.equal(m1.matchId, 'demo');
  assert.equal(m2.matchId, 'demo-2');
  assert.equal(m1.teamA.shortName, 'IND');
  assert.equal(m2.teamA.shortName, 'ENG');

  // Start both loops with a long interval, then step each independently
  startSimulatorLoop('demo', 60000);
  startSimulatorLoop('demo-2', 60000);
  assert.equal(isSimulatorRunning('demo'), true);
  assert.equal(isSimulatorRunning('demo-2'), true);

  // Stop only demo-1 and verify demo-2 stays running
  stopSimulatorLoop('demo');
  assert.equal(isSimulatorRunning('demo'), false);
  assert.equal(isSimulatorRunning('demo-2'), true);

  const b1a = await advanceMatchOnce('demo');
  const b1b = await advanceMatchOnce('demo');
  const b2a = await advanceMatchOnce('demo-2');

  assert.equal(b1a.ball.seq, 1);
  assert.equal(b1b.ball.seq, 2);
  assert.equal(b2a.ball.seq, 1);
  assert.equal(b1a.ball.matchId, 'demo');
  assert.equal(b2a.ball.matchId, 'demo-2');

  stopSimulatorLoop('demo-2');
});

test('Poll creation uses durationHours accurately and sets closesAt in hours', async () => {
  await User.create({
    name: 'Admin',
    email: 'polladmin@example.com',
    passwordHash: await bcrypt.hash('AdminPass123!', 10),
    role: 'admin',
  });
  const admin = await request(app).post('/api/auth/login').send({
    email: 'polladmin@example.com',
    password: 'AdminPass123!',
  });

  const beforeMs = Date.now();
  const res = await request(app)
    .post('/api/matches/demo/polls')
    .set('Authorization', `Bearer ${admin.body.token}`)
    .send({
      question: 'Who will win the powerplay?',
      options: ['India', 'Australia'],
      durationHours: 6,
    });

  assert.equal(res.status, 201);
  const closesAtMs = new Date(res.body.poll.closesAt).getTime();
  const diffHours = (closesAtMs - beforeMs) / (3600 * 1000);
  assert.ok(diffHours >= 5.99 && diffHours <= 6.05, `Expected ~6h, got ${diffHours}`);
});

test('Admin DLS Calculator computes ICC Standard Edition targets and validates R1/R2', async () => {
  await User.create({
    name: 'Admin',
    email: 'dlsadmin@example.com',
    passwordHash: await bcrypt.hash('AdminPass123!', 10),
    role: 'admin',
  });
  const admin = await request(app).post('/api/auth/login').send({
    email: 'dlsadmin@example.com',
    password: 'AdminPass123!',
  });
  const fan = await request(app).post('/api/auth/signup').send({
    name: 'Fan',
    email: 'dlsfan@example.com',
    password: 'Password123!',
  });

  // Non-admin rejected
  const fanRes = await request(app)
    .post('/api/admin/dls')
    .set('Authorization', `Bearer ${fan.body.token}`)
    .send({ firstInningsScore: 180, resourceTeam1Pct: 100, resourceTeam2Pct: 80 });
  assert.equal(fanRes.status, 403);

  // R2 < R1 case
  const resLess = await request(app)
    .post('/api/admin/dls')
    .set('Authorization', `Bearer ${admin.body.token}`)
    .send({
      format: 'T20',
      firstInningsScore: 200,
      currentTeam2Score: 100,
      resourceTeam1Pct: 100,
      resourceTeam2Pct: 80,
    });
  assert.equal(resLess.status, 200);
  assert.equal(resLess.body.parScore, 160);
  assert.equal(resLess.body.revisedTarget, 161);
  assert.equal(resLess.body.requiredRuns, 61);

  // R2 > R1 case (G50 = 245)
  const resMore = await request(app)
    .post('/api/admin/dls')
    .set('Authorization', `Bearer ${admin.body.token}`)
    .send({
      format: 'ODI',
      firstInningsScore: 250,
      currentTeam2Score: 0,
      resourceTeam1Pct: 80,
      resourceTeam2Pct: 100,
    });
  assert.equal(resMore.status, 200);
  assert.equal(resMore.body.parScore, 299);
  assert.equal(resMore.body.revisedTarget, 300);

  // Invalid R1/R2 rejected
  const resBad = await request(app)
    .post('/api/admin/dls')
    .set('Authorization', `Bearer ${admin.body.token}`)
    .send({ firstInningsScore: 180, resourceTeam1Pct: 0, resourceTeam2Pct: 80 });
  assert.equal(resBad.status, 400);
});
