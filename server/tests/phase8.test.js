import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-phase8';
delete process.env.GEMINI_API_KEY;

const { createApp } = await import('../src/app.js');
const { createRedisPubSub } = await import('../src/config/redis.js');
const { InningsSummary } = await import('../src/models/InningsSummary.js');
const { generateAndSaveInningsSummary } = await import('../src/services/inningsSummary.js');

const storedSummaries = new Map();
const orig = {};
let app;

function createInMemoryRedisFactory(broker) {
  broker.leases ||= new Map();
  return () => {
    const subs = new Map();
    const client = {
      on() {},
      duplicate() {
        return createInMemoryRedisFactory(broker)();
      },
      async connect() {},
      async subscribe(channel, handler) {
        if (!broker.has(channel)) broker.set(channel, new Set());
        broker.get(channel).add(handler);
        subs.set(channel, handler);
      },
      async unsubscribe(channel) {
        const handler = subs.get(channel);
        if (handler && broker.has(channel)) {
          broker.get(channel).delete(handler);
        }
        subs.delete(channel);
      },
      async publish(channel, payload) {
        const set = broker.get(channel);
        if (!set) return 0;
        for (const handler of set) handler(payload);
        return set.size;
      },
      async set(key, value, options = {}) {
        const existing = broker.leases.get(key);
        if (existing && existing.expiresAt > Date.now()) {
          if (options.NX) return null;
        }
        broker.leases.set(key, {
          value,
          expiresAt: Date.now() + Number(options.PX || 30000),
        });
        return 'OK';
      },
      async eval(script, { keys, arguments: args }) {
        const [key] = keys;
        const [token, ttl] = args;
        const existing = broker.leases.get(key);
        if (!existing || existing.expiresAt <= Date.now() || existing.value !== token) {
          return 0;
        }
        if (script.includes('pexpire')) {
          existing.expiresAt = Date.now() + Number(ttl);
          return 1;
        }
        if (script.includes('del')) {
          broker.leases.delete(key);
          return 1;
        }
        return 0;
      },
      async quit() {},
    };
    return client;
  };
}

before(() => {
  orig.findOneAndUpdate = InningsSummary.findOneAndUpdate;
  orig.find = InningsSummary.find;

  InningsSummary.findOneAndUpdate = async (filter, update) => {
    const key = `${filter.matchId}:${filter.cycleId}:${filter.innings}`;
    const doc = {
      _id: key,
      ...update,
      createdAt: new Date(),
      toPublicJSON() {
        return {
          type: 'innings_summary',
          id: this._id,
          matchId: this.matchId,
          cycleId: this.cycleId,
          innings: this.innings,
          battingTeam: this.battingTeam,
          bowlingTeam: this.bowlingTeam,
          runs: this.runs,
          wickets: this.wickets,
          overs: this.overs,
          runRate: this.runRate,
          summary: this.summary,
          highlights: this.highlights,
          source: this.source,
          createdAt: this.createdAt,
        };
      },
    };
    storedSummaries.set(key, doc);
    return doc;
  };

  InningsSummary.find = (q) => ({
    sort() {
      return {
        limit: async () =>
          [...storedSummaries.values()].filter((s) => s.matchId === q.matchId),
      };
    },
  });

  app = createApp();
});

beforeEach(() => {
  storedSummaries.clear();
});

after(() => {
  InningsSummary.findOneAndUpdate = orig.findOneAndUpdate;
  InningsSummary.find = orig.find;
});

test('Redis pub/sub shares events between two instances without echo loops', async () => {
  const broker = new Map();
  const factory = createInMemoryRedisFactory(broker);

  const busA = createRedisPubSub({
    redisUrl: 'redis://mock:6379',
    instanceId: 'instance-A',
    clientFactory: factory,
  });
  const busB = createRedisPubSub({
    redisUrl: 'redis://mock:6379',
    instanceId: 'instance-B',
    clientFactory: factory,
  });

  const receivedA = [];
  const receivedB = [];
  busA.onRemoteEvent((evt) => receivedA.push(evt));
  busB.onRemoteEvent((evt) => receivedB.push(evt));

  const statusA = await busA.connect();
  const statusB = await busB.connect();
  assert.equal(statusA.connected, true);
  assert.equal(statusB.connected, true);

  await busA.publish({ type: 'ball', matchId: 'demo', seq: 42 });

  // Instance B receives it; Instance A ignores its own echoed event
  assert.equal(receivedB.length, 1);
  assert.equal(receivedB[0].seq, 42);
  assert.equal(receivedA.length, 0);

  await busA.close();
  await busB.close();
});

test('Redis simulator leases allow only one instance and transfer ownership on release', async () => {
  const broker = new Map();
  const factory = createInMemoryRedisFactory(broker);
  const busA = createRedisPubSub({
    redisUrl: 'redis://mock:6379',
    instanceId: 'instance-A',
    clientFactory: factory,
  });
  const busB = createRedisPubSub({
    redisUrl: 'redis://mock:6379',
    instanceId: 'instance-B',
    clientFactory: factory,
  });
  await busA.connect();
  await busB.connect();

  const leaseA = await busA.acquireLease('match:demo', { leaseMs: 1000 });
  assert.ok(leaseA);
  assert.equal(await leaseA.renew(), true);
  assert.equal(await busB.acquireLease('match:demo', { leaseMs: 1000 }), null);

  await leaseA.release();
  const leaseB = await busB.acquireLease('match:demo', { leaseMs: 1000 });
  assert.ok(leaseB);
  await busA.close();
  await busB.close();
});

test('generateAndSaveInningsSummary creates 3 highlights (template & AI) and GET /summaries returns it', async () => {
  const match = {
    matchId: 'demo',
    cycleId: 1,
    innings: 1,
    teamA: { name: 'India', shortName: 'IND' },
    teamB: { name: 'Australia', shortName: 'AUS' },
    scores: [
      {
        innings: 1,
        battingTeam: 'IND',
        bowlingTeam: 'AUS',
        runs: 185,
        wickets: 5,
        overs: '20.0',
        runRate: 9.25,
        extras: { total: 8, wides: 5, noBalls: 1, byes: 1, legByes: 1 },
      },
    ],
  };

  const balls = [
    {
      seq: 1,
      innings: 1,
      over: 0,
      ballInOver: 1,
      isLegal: true,
      batter: 'Rohit Sharma',
      bowler: 'Mitchell Starc',
      runs: 6,
      runsOffBat: 6,
      extras: { type: 'none', runs: 0 },
      isWicket: false,
    },
    {
      seq: 2,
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
      wicket: { kind: 'bowled', batterOut: 'Rohit Sharma' },
    },
  ];

  // Fallback template mode
  const tpl = await generateAndSaveInningsSummary(match, 1, {
    balls,
    aiFn: async () => {
      throw new Error('AI unavailable');
    },
  });
  assert.equal(tpl.type, 'innings_summary');
  assert.equal(tpl.source, 'template');
  assert.equal(tpl.highlights.length, 3);
  assert.ok(tpl.summary.includes('185/5'));

  // API returns persisted summary
  const res = await request(app).get('/api/matches/demo/summaries');
  assert.equal(res.status, 200);
  assert.equal(res.body.summaries.length, 1);
  assert.equal(res.body.summaries[0].highlights.length, 3);

  // AI JSON mode
  const aiSummary = await generateAndSaveInningsSummary(match, 1, {
    balls,
    aiFn: async () =>
      JSON.stringify({
        summary: 'IND posted 185/5 in 20.0 overs at 9.25 per over.',
        highlights: [
          'Rohit Sharma smashed a six off the opening ball.',
          'Mitchell Starc struck back with a bowled wicket.',
          'IND finished with 8 extras in the innings.',
        ],
      }),
  });
  assert.equal(aiSummary.source, 'ai');
  assert.equal(aiSummary.highlights.length, 3);
});
