import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import request from 'supertest';
import { WebSocket } from 'ws';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-remediation';

const { createApp } = await import('../src/app.js');
const { Match } = await import('../src/models/Match.js');
const { Ball } = await import('../src/models/Ball.js');
const { User } = await import('../src/models/User.js');
const { ChatMessage } = await import('../src/models/ChatMessage.js');
const { createRedisPubSub } = await import('../src/config/redis.js');
const { createWsHub } = await import('../src/services/wsHub.js');
const { answerMatchQuestion } = await import('../src/services/askMatch.js');
const {
  advanceMatchOnce,
  ensureDemoMatch,
  normalizeSimulationInterval,
  startSimulatorLoop,
  stopSimulatorLoop,
} = await import('../src/services/simulator.js');

const matches = new Map();
const balls = [];
const users = new Map();
const chatMessages = [];
const orig = {};

function wrapMatch(data) {
  const m = {
    _id: data._id || crypto.randomBytes(12).toString('hex'),
    ...data,
    innings: data.innings ?? 1,
    currentSeq: data.currentSeq ?? 0,
    cycleId: data.cycleId ?? 1,
    scores: data.scores || [],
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
        format: this.format,
        oversLimit: this.oversLimit,
        teamA: this.teamA,
        teamB: this.teamB,
        status: this.status,
        phase: this.phase,
        innings: this.innings,
        currentSeq: this.currentSeq,
        cycleId: this.cycleId,
        target: this.target,
        simulatorEnabled: this.simulatorEnabled,
        simulationSpeedMs: this.simulationSpeedMs,
        scores: this.scores,
      };
    },
  };
  return m;
}

before(() => {
  orig.matchFindOne = Match.findOne;
  orig.matchCreate = Match.create;
  orig.ballFindOne = Ball.findOne;
  orig.ballFind = Ball.find;
  orig.ballCreate = Ball.create;
  orig.ballUpdateOne = Ball.updateOne;
  orig.userFindOne = User.findOne;
  orig.userFindById = User.findById;
  orig.userCreate = User.create;
  orig.chatFind = ChatMessage.find;
  orig.chatCreate = ChatMessage.create;

  Match.findOne = async (q) => matches.get(q.matchId) || null;
  Match.create = async (data) => {
    const m = wrapMatch(data);
    matches.set(m.matchId, m);
    return m;
  };
  Ball.findOne = (q) => {
    const filtered = balls.filter(
      (b) =>
        (!q.matchId || b.matchId === q.matchId) &&
        (!q.seq?.$gt || b.seq > q.seq.$gt) &&
        (q.postProcessingPending === undefined || b.postProcessingPending === q.postProcessingPending)
    );
    return {
      sort(spec) {
        filtered.sort((a, b) => (spec?.seq === -1 ? b.seq - a.seq : a.seq - b.seq));
        return this;
      },
      lean: async () => filtered[0] || null,
    };
  };
  Ball.find = (q) => {
    const filtered = balls.filter(
      (b) =>
        (!q.matchId || b.matchId === q.matchId) &&
        (!q.seq?.$gt || b.seq > q.seq.$gt) &&
        (!q.cycleId || b.cycleId === q.cycleId) &&
        (!q.innings || b.innings === q.innings)
    );
    let lim = null;
    return {
      sort(spec) {
        filtered.sort((a, b) => (spec?.seq === -1 ? b.seq - a.seq : a.seq - b.seq));
        return this;
      },
      limit(n) {
        lim = n;
        return this;
      },
      lean: async () => (lim ? filtered.slice(0, lim) : filtered),
    };
  };
  const stubBallCreate = async (data) => {
    if (balls.some((b) => b.matchId === data.matchId && b.seq === data.seq)) {
      const err = new Error('Duplicate seq');
      err.code = 11000;
      throw err;
    }
    const b = { _id: crypto.randomBytes(12).toString('hex'), ...data };
    balls.push(b);
    return b;
  };
  Ball.create = stubBallCreate;
  orig.stubBallCreate = stubBallCreate;
  Ball.updateOne = async () => ({ matchedCount: 1 });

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

  ChatMessage.find = (q) => {
    const filtered = chatMessages.filter((c) => !q.matchId || c.matchId === q.matchId);
    let lim = 50;
    return {
      sort() {
        filtered.sort((a, b) => b.createdAt - a.createdAt);
        return this;
      },
      limit(n) {
        lim = n;
        return Promise.resolve(filtered.slice(0, lim));
      },
    };
  };
  ChatMessage.create = async (data) => {
    const doc = {
      _id: crypto.randomBytes(12).toString('hex'),
      ...data,
      reactions: [],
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
    chatMessages.push(doc);
    return doc;
  };
});

after(async () => {
  await stopSimulatorLoop('demo');
  Match.findOne = orig.matchFindOne;
  Match.create = orig.matchCreate;
  Ball.findOne = orig.ballFindOne;
  Ball.find = orig.ballFind;
  Ball.create = orig.ballCreate;
  Ball.updateOne = orig.ballUpdateOne;
  User.findOne = orig.userFindOne;
  User.findById = orig.userFindById;
  User.create = orig.userCreate;
  ChatMessage.find = orig.chatFind;
  ChatMessage.create = orig.chatCreate;
});

beforeEach(async () => {
  await stopSimulatorLoop('demo');
  matches.clear();
  balls.length = 0;
  users.clear();
  chatMessages.length = 0;
});

test('normalizeSimulationInterval caps demo at 3000 ms and rejects invalid persisted speeds', () => {
  assert.equal(normalizeSimulationInterval('demo', 2500), 2500);
  assert.equal(normalizeSimulationInterval('demo', 5000), 2500);
  assert.equal(normalizeSimulationInterval('demo', -100), 2500);
  assert.equal(normalizeSimulationInterval('demo', NaN), 2500);
  assert.equal(normalizeSimulationInterval('demo', 1500), 1500);
  assert.equal(normalizeSimulationInterval('demo-2', 5000), 5000);
});

test('Manual advanceMatchOnce calls serialize per match without duplicate sequences', async () => {
  await ensureDemoMatch('demo');
  const results = await Promise.all([
    advanceMatchOnce('demo'),
    advanceMatchOnce('demo'),
    advanceMatchOnce('demo'),
  ]);
  const seqs = results.map((r) => r.ball.seq).sort((a, b) => a - b);
  assert.deepEqual(seqs, [1, 2, 3]);
});

test('stopSimulatorLoop drains an active critical tick before releasing lease', async () => {
  await ensureDemoMatch('demo');
  const events = [];
  let releaseBallCreate;
  const ballCreateStarted = new Promise((resolve) => {
    const prevCreate = orig.stubBallCreate;
    Ball.create = async (data) => {
      events.push('ball_create_start');
      resolve();
      await new Promise((r) => {
        releaseBallCreate = r;
      });
      const created = await prevCreate(data);
      events.push('ball_create_done');
      return created;
    };
  });

  const lease = {
    renew: async () => true,
    release: async () => {
      events.push('lease_released');
    },
  };

  startSimulatorLoop('demo', 500, {
    leaseProvider: async () => lease,
  });

  await ballCreateStarted;
  const stopPromise = stopSimulatorLoop('demo', { drainMs: 2000 });
  // Ensure lease is NOT released yet while ball persistence is active
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(events.includes('lease_released'), false);

  releaseBallCreate();
  await stopPromise;
  Ball.create = orig.stubBallCreate;

  assert.deepEqual(events, ['ball_create_start', 'ball_create_done', 'lease_released']);
});

test('Innings transition advances innings_break -> innings 2 -> completed -> cycle 2 without resetting seq', async () => {
  const m = await ensureDemoMatch('demo');
  m.oversLimit = 1;
  m.scores[0].legalBalls = 5;
  m.scores[0].runs = 10;
  await m.save();

  // Ball 1 completes over 1 -> innings_break
  const r1 = await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 4, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
  });
  assert.equal(r1.match.phase, 'innings_break');
  assert.equal(r1.ball.seq, 1);

  // Next ball transitions to innings 2
  const r2 = await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 6, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
  });
  assert.equal(r2.match.innings, 2);
  assert.equal(r2.ball.seq, 2);

  // Complete chase -> completed
  const r3 = await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 6, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
  });
  await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 6, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
  });
  const mAfter = await Match.findOne({ matchId: 'demo' });
  assert.equal(mAfter.phase, 'completed');

  // Next ball starts cycle 2 without resetting seq
  const rNext = await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 1, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
  });
  assert.equal(rNext.match.cycleId, 2);
  assert.equal(rNext.match.innings, 1);
  assert.ok(rNext.ball.seq > r3.ball.seq);
});

test('Redis pub/sub configures reconnect strategy and recovers state on ready after disconnect', async () => {
  const listenersMap = new Map();
  let capturedOptions = null;

  function makeFakeClient() {
    const handlers = new Map();
    const client = {
      isOpen: true,
      on(ev, fn) {
        handlers.set(ev, fn);
      },
      emit(ev, ...args) {
        handlers.get(ev)?.(...args);
      },
      duplicate() {
        return makeFakeClient();
      },
      async connect() {
        this.isOpen = true;
      },
      async subscribe() {},
      async unsubscribe() {},
      async quit() {
        this.isOpen = false;
      },
      async set() {
        return 'OK';
      },
      async eval() {
        return 1;
      },
    };
    listenersMap.set(listenersMap.size, client);
    return client;
  }

  const bus = createRedisPubSub({
    redisUrl: 'redis://localhost:6379',
    clientFactory: (opts) => {
      capturedOptions = opts;
      return makeFakeClient();
    },
  });

  const status = await bus.connect();
  assert.equal(status.connected, true);
  assert.equal(typeof capturedOptions.socket.reconnectStrategy, 'function');
  assert.ok(capturedOptions.socket.reconnectStrategy(1) >= 250);

  // Simulate disconnect -> lease acquisition fails closed
  const pub = listenersMap.get(0);
  const sub = listenersMap.get(1);
  pub.isOpen = false;
  pub.emit('end');
  assert.equal(bus.isConnected(), false);
  assert.equal(await bus.acquireLease('match:demo'), null);

  // Simulate reconnect -> lease acquisition succeeds again
  pub.isOpen = true;
  sub.isOpen = true;
  pub.emit('ready');
  assert.equal(bus.isConnected(), true);
  const lease = await bus.acquireLease('match:demo');
  assert.ok(lease);
  await bus.close();
});

test('wsHub batched replay streams large backlogs across multiple batches in strict seq order', async () => {
  await ensureDemoMatch('demo');
  for (let seq = 1; seq <= 5; seq += 1) {
    await Ball.create({
      matchId: 'demo',
      cycleId: 1,
      seq,
      innings: 1,
      over: 0,
      ballInOver: seq,
      isLegal: true,
      batter: 'Rohit Sharma',
      bowler: 'Mitchell Starc',
      runs: 1,
      runsOffBat: 1,
      extras: { type: 'none', runs: 0 },
      isWicket: false,
      scoreboard: { runs: seq, wickets: 0, legalBalls: seq, overs: `0.${seq}`, runRate: 6 },
    });
  }

  const server = http.createServer();
  const hub = createWsHub(server, { path: '/ws', replayBatchSize: 2 });
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();

  const received = await new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws?matchId=demo&since=0`);
    const seqs = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball') {
        seqs.push(msg.seq);
        if (seqs.length === 5) {
          ws.close();
          resolve(seqs);
        }
      }
    });
    ws.on('error', reject);
  });

  assert.deepEqual(received, [1, 2, 3, 4, 5]);
  await hub.close();
  await new Promise((resolve) => server.close(resolve));
});

test('Ask the Match rejects AI answer that swaps player metrics or names another player', async () => {
  const match = await ensureDemoMatch('demo');
  await Ball.create({
    matchId: 'demo',
    cycleId: 1,
    seq: 1,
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
    scoreboard: { runs: 4, wickets: 0, legalBalls: 1, overs: '0.1', runRate: 24 },
  });
  await Ball.create({
    matchId: 'demo',
    cycleId: 1,
    seq: 2,
    innings: 1,
    over: 0,
    ballInOver: 2,
    isLegal: true,
    batter: 'Virat Kohli',
    bowler: 'Mitchell Starc',
    runs: 2,
    runsOffBat: 2,
    extras: { type: 'none', runs: 0 },
    isWicket: false,
    scoreboard: { runs: 6, wickets: 0, legalBalls: 2, overs: '0.2', runRate: 18 },
  });

  // Swaps Rohit Sharma's runs (4) and balls (1)
  const resSwapped = await answerMatchQuestion('demo', 'How many runs has Rohit Sharma scored?', {
    match,
    balls: [...balls],
    aiFn: async () => 'Rohit Sharma has scored 1 runs off 4 balls.',
  });
  assert.equal(resSwapped.source, 'facts');
  assert.match(resSwapped.answer, /4 runs off 1 ball/i);

  // Names unrelated player Virat Kohli when asked about Rohit Sharma
  const resWrongPlayer = await answerMatchQuestion('demo', 'How many runs has Rohit Sharma scored?', {
    match,
    balls: [...balls],
    aiFn: async () => 'Virat Kohli scored 4 runs off 1 ball.',
  });
  assert.equal(resWrongPlayer.source, 'facts');
  assert.match(resWrongPlayer.answer, /Rohit Sharma has scored 4 runs/i);
});

test('Chat messages are isolated per matchId and do not leak across matches', async () => {
  const app = createApp();
  const fan = await request(app).post('/api/auth/signup').send({
    name: 'Chat Fan',
    email: 'chatiso@example.com',
    password: 'Password123!',
  });
  const auth = { Authorization: `Bearer ${fan.body.token}` };

  const post1 = await request(app).post('/api/matches/demo/chat').set(auth).send({ text: 'Go India!' });
  assert.equal(post1.status, 201);

  const getDemo2 = await request(app).get('/api/matches/demo-2/chat');
  assert.equal(getDemo2.status, 200);
  assert.equal(getDemo2.body.messages.length, 0);

  const getDemo1 = await request(app).get('/api/matches/demo/chat');
  assert.equal(getDemo1.status, 200);
  assert.equal(getDemo1.body.messages.length, 1);
  assert.equal(getDemo1.body.messages[0].text, 'Go India!');
});
