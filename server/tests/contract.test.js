import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { WebSocket } from 'ws';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'contract-test-secret';
delete process.env.GEMINI_API_KEY;

const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/User.js');
const { Match } = await import('../src/models/Match.js');
const { Ball } = await import('../src/models/Ball.js');
const { Prediction } = await import('../src/models/Prediction.js');
const { ChatMessage } = await import('../src/models/ChatMessage.js');
const { ensureDemoMatch, onBallSimulated } = await import('../src/services/simulator.js');
const { createWsHub } = await import('../src/services/wsHub.js');
const { resetRateLimits } = await import('../src/middleware/rateLimit.js');

const users = new Map();
const matches = new Map();
const balls = [];
const preds = [];
const chats = [];
const orig = {};
let server;
let wsHub;
let unsubSim;
let port;

function wrapMatch(data) {
  return {
    ...data,
    scores: data.scores ? data.scores.map((s) => ({ ...s, extras: { ...s.extras } })) : [],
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
        teamA: this.teamA,
        teamB: this.teamB,
        format: this.format,
        oversLimit: this.oversLimit,
        status: this.status,
        isDemo: this.isDemo,
        cycleId: this.cycleId,
        currentSeq: this.currentSeq,
        innings: this.innings,
        phase: this.phase,
        target: this.target,
        statusText: this.statusText,
        scores: this.scores,
      };
    },
  };
}

before(async () => {
  orig.userFindOne = User.findOne;
  orig.userFindById = User.findById;
  orig.userCreate = User.create;
  orig.matchFind = Match.find;
  orig.matchFindOne = Match.findOne;
  orig.matchCreate = Match.create;
  orig.ballFind = Ball.find;
  orig.ballFindOne = Ball.findOne;
  orig.ballCreate = Ball.create;
  orig.ballUpdateOne = Ball.updateOne;
  orig.predFind = Prediction.find;
  orig.predCreate = Prediction.create;
  orig.predAggregate = Prediction.aggregate;
  orig.chatFind = ChatMessage.find;
  orig.chatCreate = ChatMessage.create;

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

  Match.find = () => ({ sort: async () => [...matches.values()] });
  Match.findOne = async (q) => matches.get(String(q.matchId).toLowerCase()) || null;
  Match.create = async (data) => {
    const m = wrapMatch(data);
    matches.set(m.matchId, m);
    return m;
  };

  Ball.find = (q) => {
    const list = balls.filter((b) => {
      if (q.matchId && b.matchId !== q.matchId) return false;
      if (q.cycleId !== undefined && b.cycleId !== q.cycleId) return false;
      if (q.innings !== undefined && b.innings !== q.innings) return false;
      if (q.over !== undefined && b.over !== q.over) return false;
      if (q.seq?.$gt !== undefined && b.seq <= q.seq.$gt) return false;
      return true;
    });
    return {
      sort() {
        return { lean: async () => [...list].sort((a, b) => a.seq - b.seq) };
      },
      lean: async () => list,
    };
  };
  Ball.findOne = (q) => {
    const found = balls.find((b) => {
      if (q.matchId && b.matchId !== q.matchId) return false;
      if (q.cycleId !== undefined && b.cycleId !== q.cycleId) return false;
      if (q.innings !== undefined && b.innings !== q.innings) return false;
      if (q.over !== undefined && b.over !== q.over) return false;
      return true;
    });
    const obj = {
      lean: async () => found || null,
      sort(sortBy = {}) {
        return {
          lean: async () => {
            const direction = sortBy.seq === -1 ? -1 : 1;
            return balls
              .filter((b) => {
                if (q.matchId && b.matchId !== q.matchId) return false;
                if (q.seq?.$gt !== undefined && b.seq <= q.seq.$gt) return false;
                if (q.postProcessingPending === true && b.postProcessingPending !== true) return false;
                return true;
              })
              .sort((a, b) => direction * (a.seq - b.seq))[0] || null;
          },
        };
      },
    };
    return obj;
  };
  Ball.create = async (data) => {
    const b = { ...data, createdAt: new Date() };
    balls.push(b);
    return b;
  };
  Ball.updateOne = async (filter, update) => {
    const b = balls.find((x) => x.matchId === filter.matchId && x.seq === filter.seq);
    if (b && update?.$set) Object.assign(b, update.$set);
    return { modifiedCount: b ? 1 : 0 };
  };

  Prediction.find = (q) => {
    const filtered = preds.filter((p) =>
      Object.entries(q).every(([k, v]) => p[k] === v)
    );
    const p = Promise.resolve(filtered);
    p.sort = () => ({ limit: () => ({ lean: async () => [...filtered].reverse() }) });
    return p;
  };
  Prediction.create = async (data) => {
    const doc = {
      _id: crypto.randomBytes(12).toString('hex'),
      ...data,
      status: 'pending',
      actualRuns: null,
      points: null,
      createdAt: new Date(),
      async save() {
        return this;
      },
    };
    preds.push(doc);
    return doc;
  };
  Prediction.aggregate = async () => [];

  ChatMessage.find = (q) => ({
    sort() {
      return { limit: async () => chats.filter((c) => c.matchId === q.matchId).reverse() };
    },
  });
  ChatMessage.create = async (data) => {
    const doc = {
      _id: crypto.randomBytes(12).toString('hex'),
      ...data,
      createdAt: new Date(),
      toPublicJSON() {
        return {
          type: 'chat',
          id: this._id,
          matchId: this.matchId,
          userId: String(this.userId),
          userName: this.userName,
          text: this.text,
          createdAt: this.createdAt,
        };
      },
    };
    chats.push(doc);
    return doc;
  };

  const app = createApp();
  server = http.createServer(app);
  wsHub = createWsHub(server, {
    path: '/ws',
    fetchBallsAfter: async (matchId, since) =>
      balls.filter((b) => b.matchId === matchId && b.seq > since).sort((a, b) => a.seq - b.seq),
  });
  unsubSim = onBallSimulated((evt) => {
    if (evt.matchId) wsHub.broadcastToMatch(evt.matchId, evt);
  });
  await new Promise((r) => server.listen(0, r));
  port = server.address().port;
});

beforeEach(async () => {
  users.clear();
  matches.clear();
  balls.length = 0;
  preds.length = 0;
  chats.length = 0;
  resetRateLimits();
  await ensureDemoMatch();
});

after(async () => {
  unsubSim?.();
  await wsHub.close();
  await new Promise((r) => server.close(r));

  User.findOne = orig.userFindOne;
  User.findById = orig.userFindById;
  User.create = orig.userCreate;
  Match.find = orig.matchFind;
  Match.findOne = orig.matchFindOne;
  Match.create = orig.matchCreate;
  Ball.find = orig.ballFind;
  Ball.findOne = orig.ballFindOne;
  Ball.create = orig.ballCreate;
  Ball.updateOne = orig.ballUpdateOne;
  Prediction.find = orig.predFind;
  Prediction.create = orig.predCreate;
  Prediction.aggregate = orig.predAggregate;
  ChatMessage.find = orig.chatFind;
  ChatMessage.create = orig.chatCreate;
});

test('Full Section 4 API contract smoke test (HTTP + WS)', async () => {
  const api = request(server);

  // 1. Health
  const health = await api.get('/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(health.body, { status: 'ok' });

  // 2. Signup
  const signup = await api.post('/api/auth/signup').send({
    email: 'contract-fan@example.com',
    password: 'Password123!',
    name: 'Contract Fan',
  });
  assert.equal(signup.status, 201);
  assert.ok(signup.body.token);
  assert.equal(signup.body.user.role, 'fan');

  // 3. Login
  const login = await api.post('/api/auth/login').send({
    email: 'contract-fan@example.com',
    password: 'Password123!',
  });
  assert.equal(login.status, 200);
  const fanToken = login.body.token;

  // Admin account created via seed-equivalent DB write
  await User.create({
    name: 'Contract Admin',
    email: 'contract-admin@example.com',
    passwordHash: await bcrypt.hash('AdminPass123!', 10),
    role: 'admin',
  });
  const adminLogin = await api.post('/api/auth/login').send({
    email: 'contract-admin@example.com',
    password: 'AdminPass123!',
  });
  const adminToken = adminLogin.body.token;

  // 4. Matches list includes demo
  const matchList = await api.get('/api/matches');
  assert.equal(matchList.status, 200);
  assert.ok(matchList.body.matches.some((m) => m.id === 'demo'));

  // 5. Fan blocked from simulate; admin allowed
  const fanSim = await api
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${fanToken}`);
  assert.equal(fanSim.status, 403);

  // 6. Predict over 0 BEFORE it starts
  const pred = await api
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ innings: 1, over: 0, bucket: '6-10' });
  assert.equal(pred.status, 201);

  // 7. Admin simulates 2 balls
  const sim1 = await api
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(sim1.status, 200);
  assert.equal(sim1.body.ball.seq, 1);

  const sim2 = await api
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(sim2.status, 200);
  assert.equal(sim2.body.ball.seq, 2);

  // 8. GET /api/matches/:id/balls?since=1
  const ballsRes = await api.get('/api/matches/demo/balls?since=1');
  assert.equal(ballsRes.status, 200);
  assert.equal(ballsRes.body.balls.length, 1);
  assert.equal(ballsRes.body.balls[0].seq, 2);

  // 9. WS /ws?matchId=demo&since=0 replays 1,2 then streams live 3 + commentary
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
  const wsMessages = [];
  const gotLive = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS timeout')), 4000);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      wsMessages.push(msg);
      const ballSeqs = wsMessages.filter((m) => m.type === 'ball').map((m) => m.seq);
      const hasComm3 = wsMessages.some((m) => m.type === 'commentary' && m.seq === 3);
      if (ballSeqs.includes(3) && hasComm3) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  await new Promise((r) => ws.once('open', r));

  await api.post('/api/matches/demo/simulate').set('Authorization', `Bearer ${adminToken}`);
  await gotLive;
  ws.close();

  assert.deepEqual(
    wsMessages.filter((m) => m.type === 'ball').map((m) => m.seq),
    [1, 2, 3]
  );

  // 10. Leaderboard
  const lb = await api.get('/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  assert.ok(Array.isArray(lb.body.leaderboard));

  // 11. Chat
  const chat = await api
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ text: 'Exciting start!' });
  assert.equal(chat.status, 201);

  // 12. Ask the Match
  const ask = await api
    .post('/api/matches/demo/ask')
    .send({ question: 'What is the current score?' });
  assert.equal(ask.status, 200);
  assert.equal(typeof ask.body.answer, 'string');
  assert.ok(ask.body.answer.length > 0);
});
