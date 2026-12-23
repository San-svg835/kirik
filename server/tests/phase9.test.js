import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-phase9';
delete process.env.GEMINI_API_KEY;

const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/User.js');
const { Poll } = await import('../src/models/Poll.js');
const { PollVote } = await import('../src/models/PollVote.js');
const { ChatMessage } = await import('../src/models/ChatMessage.js');
const { resetRateLimits } = await import('../src/middleware/rateLimit.js');

let app;
const users = new Map();
const polls = [];
const votes = new Set();
const chats = [];
const orig = {};

function wrapPoll(data) {
  return {
    _id: data._id || crypto.randomBytes(12).toString('hex'),
    ...data,
    options: data.options.map((o) => ({ ...o })),
    markModified() {},
    async save() {
      return this;
    },
    toPublicJSON(userVoteOptionId = null) {
      const closed = Boolean(this.closed || new Date(this.closesAt).getTime() <= Date.now());
      return {
        type: 'poll_update',
        id: String(this._id),
        matchId: this.matchId,
        question: this.question,
        options: this.options.map((o) => ({ id: o.id, label: o.label, votes: o.votes || 0 })),
        totalVotes: this.totalVotes || 0,
        closesAt: this.closesAt,
        closed,
        userVoteOptionId,
        createdAt: this.createdAt || new Date(),
      };
    },
  };
}

function wrapChat(data) {
  return {
    _id: data._id || crypto.randomBytes(12).toString('hex'),
    ...data,
    reactions: data.reactions || [],
    markModified() {},
    async save() {
      return this;
    },
    toPublicJSON() {
      return {
        type: 'chat',
        id: String(this._id),
        matchId: this.matchId,
        userId: String(this.userId),
        userName: this.userName,
        avatarUrl: this.avatarUrl || '',
        text: this.text,
        replyTo: this.replyTo ? String(this.replyTo) : null,
        reactions: this.reactions,
        isPinned: Boolean(this.isPinned),
        isAnnouncement: Boolean(this.isAnnouncement),
        createdAt: this.createdAt || new Date(),
      };
    },
  };
}

before(() => {
  orig.userFindOne = User.findOne;
  orig.userFindById = User.findById;
  orig.userCreate = User.create;
  orig.pollCreate = Poll.create;
  orig.pollFind = Poll.find;
  orig.pollFindOne = Poll.findOne;
  orig.voteCreate = PollVote.create;
  orig.chatCreate = ChatMessage.create;
  orig.chatFindOne = ChatMessage.findOne;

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

  Poll.create = async (data) => {
    const p = wrapPoll(data);
    polls.push(p);
    return p;
  };
  Poll.find = (q) => ({
    sort() {
      return {
        limit: async () => polls.filter((p) => p.matchId === q.matchId),
      };
    },
  });
  Poll.findOne = async (q) =>
    polls.find((p) => String(p._id) === String(q._id) && p.matchId === q.matchId) || null;

  PollVote.create = async ({ pollId, userId, optionId }) => {
    const key = `${pollId}:${userId}`;
    if (votes.has(key)) {
      const err = new Error('Duplicate vote');
      err.code = 11000;
      throw err;
    }
    votes.add(key);
    return { pollId, userId, optionId };
  };

  ChatMessage.create = async (data) => {
    const c = wrapChat(data);
    chats.push(c);
    return c;
  };
  ChatMessage.findOne = async (q) =>
    chats.find((c) => String(c._id) === String(q._id) && c.matchId === q.matchId) || null;

  app = createApp();
});

beforeEach(() => {
  users.clear();
  polls.length = 0;
  votes.clear();
  chats.length = 0;
  resetRateLimits();
});

after(() => {
  User.findOne = orig.userFindOne;
  User.findById = orig.userFindById;
  User.create = orig.userCreate;
  Poll.create = orig.pollCreate;
  Poll.find = orig.pollFind;
  Poll.findOne = orig.pollFindOne;
  PollVote.create = orig.voteCreate;
  ChatMessage.create = orig.chatCreate;
  ChatMessage.findOne = orig.chatFindOne;
});

test('Polls allow admin creation, one vote per fan, and auto-close expired polls', async () => {
  const fan = await request(app).post('/api/auth/signup').send({
    name: 'Poll Fan',
    email: 'pollfan@example.com',
    password: 'Password123!',
  });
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

  // Fan cannot create poll
  const forbidden = await request(app)
    .post('/api/matches/demo/polls')
    .set('Authorization', `Bearer ${fan.body.token}`)
    .send({ question: 'Who wins?', options: ['India', 'Australia'] });
  assert.equal(forbidden.status, 403);

  // Admin creates poll
  const created = await request(app)
    .post('/api/matches/demo/polls')
    .set('Authorization', `Bearer ${admin.body.token}`)
    .send({ question: 'Who wins?', options: ['India', 'Australia'], durationSeconds: 60 });
  assert.equal(created.status, 201);
  const pollId = created.body.poll.id;

  // Fan votes once
  const vote1 = await request(app)
    .post(`/api/matches/demo/polls/${pollId}/vote`)
    .set('Authorization', `Bearer ${fan.body.token}`)
    .send({ optionId: 'opt-1' });
  assert.equal(vote1.status, 201);
  assert.equal(vote1.body.poll.totalVotes, 1);

  // Duplicate vote rejected (409)
  const voteDup = await request(app)
    .post(`/api/matches/demo/polls/${pollId}/vote`)
    .set('Authorization', `Bearer ${fan.body.token}`)
    .send({ optionId: 'opt-2' });
  assert.equal(voteDup.status, 409);

  // Expire poll -> auto-closes on next read/vote
  polls[0].closesAt = new Date(Date.now() - 1000);
  const closedRes = await request(app).get('/api/matches/demo/polls');
  assert.equal(closedRes.status, 200);
  assert.equal(closedRes.body.polls[0].closed, true);
});

test('Chat extras support replies, emoji reaction toggle, and admin-only pinning', async () => {
  const fan = await request(app).post('/api/auth/signup').send({
    name: 'Chat Extra Fan',
    email: 'extra@example.com',
    password: 'Password123!',
  });
  await User.create({
    name: 'Admin',
    email: 'pinadmin@example.com',
    passwordHash: await bcrypt.hash('AdminPass123!', 10),
    role: 'admin',
  });
  const admin = await request(app).post('/api/auth/login').send({
    email: 'pinadmin@example.com',
    password: 'AdminPass123!',
  });

  const msg1 = await request(app)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fan.body.token}`)
    .send({ text: 'First cheer!' });
  assert.equal(msg1.status, 201);
  const msg1Id = msg1.body.message.id;

  const reply = await request(app)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fan.body.token}`)
    .send({ text: 'Totally agree!', replyTo: msg1Id });
  assert.equal(reply.status, 201);
  assert.equal(reply.body.message.replyTo, msg1Id);

  // Emoji reaction toggle on / off
  const reactOn = await request(app)
    .post(`/api/matches/demo/chat/${msg1Id}/react`)
    .set('Authorization', `Bearer ${fan.body.token}`)
    .send({ emoji: '🔥' });
  assert.equal(reactOn.status, 200);
  assert.equal(reactOn.body.message.reactions[0].emoji, '🔥');
  assert.equal(reactOn.body.message.reactions[0].userIds.length, 1);

  const reactOff = await request(app)
    .post(`/api/matches/demo/chat/${msg1Id}/react`)
    .set('Authorization', `Bearer ${fan.body.token}`)
    .send({ emoji: '🔥' });
  assert.equal(reactOff.status, 200);
  assert.equal(reactOff.body.message.reactions.length, 0);

  // Fan cannot pin; admin can pin
  const fanPin = await request(app)
    .patch(`/api/matches/demo/chat/${msg1Id}/pin`)
    .set('Authorization', `Bearer ${fan.body.token}`)
    .send({ isPinned: true });
  assert.equal(fanPin.status, 403);

  const adminPin = await request(app)
    .patch(`/api/matches/demo/chat/${msg1Id}/pin`)
    .set('Authorization', `Bearer ${admin.body.token}`)
    .send({ isPinned: true });
  assert.equal(adminPin.status, 200);
  assert.equal(adminPin.body.message.isPinned, true);
  assert.equal(adminPin.body.message.isAnnouncement, true);
});
