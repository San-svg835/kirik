import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import crypto from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-chat';
delete process.env.GEMINI_API_KEY;

const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/User.js');
const { ChatMessage } = await import('../src/models/ChatMessage.js');
const { resetRateLimits } = await import('../src/middleware/rateLimit.js');
const { moderateMessage } = await import('../src/services/moderation.js');
const { subscribeEvents } = await import('../src/services/eventBus.js');

let app;
const users = new Map();
const messages = [];
const published = [];
let unsub;
const orig = {};

before(() => {
  orig.userFindOne = User.findOne;
  orig.userFindById = User.findById;
  orig.userCreate = User.create;
  orig.chatCreate = ChatMessage.create;
  orig.chatFind = ChatMessage.find;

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
          avatarUrl: this.avatarUrl || '',
          text: this.text,
          moderationMethod: this.moderation?.method || 'filter',
          createdAt: this.createdAt,
        };
      },
    };
    messages.push(doc);
    return doc;
  };

  ChatMessage.find = (q) => ({
    sort() {
      return {
        limit: async () =>
          messages
            .filter((m) => m.matchId === q.matchId)
            .slice()
            .reverse(),
      };
    },
  });

  unsub = subscribeEvents((evt) => published.push(evt));
  app = createApp();
});

beforeEach(() => {
  users.clear();
  messages.length = 0;
  published.length = 0;
  resetRateLimits();
});

after(() => {
  unsub?.();
  User.findOne = orig.userFindOne;
  User.findById = orig.userFindById;
  User.create = orig.userCreate;
  ChatMessage.create = orig.chatCreate;
  ChatMessage.find = orig.chatFind;
});

test('moderateMessage uses AI when available and falls back to word filter on error', async () => {
  let moderationTimeout;
  const blockedByAi = await moderateMessage('some borderline spam', {
    aiFn: async ({ timeoutMs }) => {
      moderationTimeout = timeoutMs;
      return 'BLOCK';
    },
  });
  assert.equal(blockedByAi.allowed, false);
  assert.equal(blockedByAi.method, 'ai');
  assert.equal(moderationTimeout, 3000);

  const allowedByAi = await moderateMessage('Great shot Virat!', {
    aiFn: async () => 'ALLOW',
  });
  assert.equal(allowedByAi.allowed, true);
  assert.equal(allowedByAi.method, 'ai');

  const fallbackBlocked = await moderateMessage('you are an idiot', {
    aiFn: async () => {
      throw new Error('AI down');
    },
  });
  assert.equal(fallbackBlocked.allowed, false);
  assert.equal(fallbackBlocked.method, 'filter');
});

test('POST /api/matches/demo/chat requires auth, blocks abuse with 422 before saving/broadcasting', async () => {
  const unauth = await request(app).post('/api/matches/demo/chat').send({ text: 'hello' });
  assert.equal(unauth.status, 401);

  const fan = await request(app).post('/api/auth/signup').send({
    name: 'Chat Fan',
    email: 'chatfan@example.com',
    password: 'Password123!',
  });

  const abusive = await request(app)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fan.body.token}`)
    .send({ text: 'you are an idiot' });
  assert.equal(abusive.status, 422);
  assert.equal(messages.length, 0);
  assert.equal(published.length, 0);

  const clean = await request(app)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fan.body.token}`)
    .send({ text: 'What a cover drive!' });
  assert.equal(clean.status, 201);
  assert.equal(messages.length, 1);
  assert.equal(published.length, 1);
  assert.equal(published[0].type, 'chat');

  const history = await request(app).get('/api/matches/demo/chat');
  assert.equal(history.status, 200);
  assert.equal(history.body.messages.length, 1);
  assert.equal(history.body.messages[0].text, 'What a cover drive!');
});

test('POST /api/matches/demo/chat rate limits user to 5 messages in 10 seconds (HTTP 429)', async () => {
  const fan = await request(app).post('/api/auth/signup').send({
    name: 'Fast Fan',
    email: 'fast@example.com',
    password: 'Password123!',
  });

  for (let i = 1; i <= 5; i += 1) {
    const res = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fan.body.token}`)
      .send({ text: `Cheer #${i}` });
    assert.equal(res.status, 201);
  }

  const sixth = await request(app)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fan.body.token}`)
    .send({ text: 'Cheer #6' });
  assert.equal(sixth.status, 429);
});
