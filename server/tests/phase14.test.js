import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-phase14';

const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/User.js');
const { Match } = await import('../src/models/Match.js');
const { Team } = await import('../src/models/Team.js');
const { Player } = await import('../src/models/Player.js');
const { Follow } = await import('../src/models/Follow.js');
const { isSimulatorRunning, startSimulatorLoop, stopSimulatorLoop } = await import(
  '../src/services/simulator.js'
);

let app;
const users = new Map();
const teams = new Map();
const players = new Map();
const follows = [];
const matches = new Map();
const orig = {};

function wrapTeam(data) {
  return {
    _id: data._id || crypto.randomBytes(12).toString('hex'),
    ...data,
    followerCount: data.followerCount || 0,
    async save() {
      teams.set(this.slug, this);
      return this;
    },
    toPublicJSON(isFollowing = false) {
      return {
        id: this.slug,
        slug: this.slug,
        name: this.name,
        shortName: this.shortName,
        followerCount: this.followerCount,
        isFollowing,
      };
    },
  };
}

before(() => {
  orig.userFindOne = User.findOne;
  orig.userFindById = User.findById;
  orig.userCreate = User.create;
  orig.teamFindOne = Team.findOne;
  orig.teamCreate = Team.create;
  orig.followCreate = Follow.create;
  orig.followFindOneAndDelete = Follow.findOneAndDelete;
  orig.followFind = Follow.find;
  orig.matchFindOne = Match.findOne;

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

  Team.findOne = async (q) => teams.get(String(q.slug).toLowerCase()) || null;
  Team.create = async (data) => {
    if (teams.has(data.slug)) {
      const e = new Error('Dup');
      e.code = 11000;
      throw e;
    }
    const t = wrapTeam(data);
    teams.set(t.slug, t);
    return t;
  };

  Follow.create = async ({ userId, targetType, targetId }) => {
    if (
      follows.some(
        (f) => String(f.userId) === String(userId) && f.targetType === targetType && f.targetId === targetId
      )
    ) {
      const e = new Error('Dup follow');
      e.code = 11000;
      throw e;
    }
    const doc = { userId, targetType, targetId };
    follows.push(doc);
    return doc;
  };

  Follow.findOneAndDelete = async ({ userId, targetType, targetId }) => {
    const idx = follows.findIndex(
      (f) => String(f.userId) === String(userId) && f.targetType === targetType && f.targetId === targetId
    );
    if (idx === -1) return null;
    return follows.splice(idx, 1)[0];
  };

  Follow.find = (q) => ({
    lean: async () => follows.filter((f) => String(f.userId) === String(q.userId)),
  });

  Match.findOne = async (q) => matches.get(String(q.matchId).toLowerCase()) || null;

  app = createApp();
});

beforeEach(() => {
  users.clear();
  teams.clear();
  players.clear();
  follows.length = 0;
  matches.clear();

  teams.set('ind', wrapTeam({ slug: 'ind', name: 'India', shortName: 'IND', followerCount: 0 }));

  matches.set('demo', {
    matchId: 'demo',
    title: 'India vs Australia',
    teamA: { name: 'India', shortName: 'IND' },
    teamB: { name: 'Australia', shortName: 'AUS' },
    cycleId: 1,
    currentSeq: 10,
    innings: 1,
    phase: 'playing',
    status: 'live',
    simulatorEnabled: true,
    simulationSpeedMs: 60000,
    scores: [{ innings: 1, battingTeam: 'IND', bowlingTeam: 'AUS', runs: 20, wickets: 0 }],
    async save() {
      return this;
    },
    toPublicJSON() {
      return {
        id: this.matchId,
        matchId: this.matchId,
        cycleId: this.cycleId,
        currentSeq: this.currentSeq,
        innings: this.innings,
        phase: this.phase,
        status: this.status,
        simulatorEnabled: this.simulatorEnabled,
        simulationSpeedMs: this.simulationSpeedMs,
      };
    },
  });
});

after(() => {
  stopSimulatorLoop('demo');
  User.findOne = orig.userFindOne;
  User.findById = orig.userFindById;
  User.create = orig.userCreate;
  Team.findOne = orig.teamFindOne;
  Team.create = orig.teamCreate;
  Follow.create = orig.followCreate;
  Follow.findOneAndDelete = orig.followFindOneAndDelete;
  Follow.find = orig.followFind;
  Match.findOne = orig.matchFindOne;
});

test('Admin routes reject fan tokens (403) and allow admin tokens', async () => {
  const fan = await request(app).post('/api/auth/signup').send({
    name: 'Fan',
    email: 'fan14@example.com',
    password: 'Password123!',
  });

  const fanOverview = await request(app)
    .get('/api/admin/overview')
    .set('Authorization', `Bearer ${fan.body.token}`);
  assert.equal(fanOverview.status, 403);

  await User.create({
    name: 'Admin',
    email: 'adm14@example.com',
    passwordHash: await bcrypt.hash('AdminPass123!', 10),
    role: 'admin',
  });
  const admin = await request(app).post('/api/auth/login').send({
    email: 'adm14@example.com',
    password: 'AdminPass123!',
  });

  const aiStatus = await request(app)
    .get('/api/admin/ai-status')
    .set('Authorization', `Bearer ${admin.body.token}`);
  assert.equal(aiStatus.status, 200);
  assert.equal(aiStatus.body.geminiApiKey, undefined);
});

test('Simulation lifecycle start -> pause -> resume -> stop -> restart updates state and halts timer cleanly', async () => {
  await User.create({
    name: 'Admin',
    email: 'simadm@example.com',
    passwordHash: await bcrypt.hash('AdminPass123!', 10),
    role: 'admin',
  });
  const admin = await request(app).post('/api/auth/login').send({
    email: 'simadm@example.com',
    password: 'AdminPass123!',
  });
  const auth = { Authorization: `Bearer ${admin.body.token}` };

  const startRes = await request(app).post('/api/matches/demo/simulate').set(auth).send({ action: 'start', speedMs: 60000 });
  assert.equal(startRes.status, 200);
  assert.equal(isSimulatorRunning('demo'), true);

  const pauseRes = await request(app).post('/api/matches/demo/simulate').set(auth).send({ action: 'pause' });
  assert.equal(pauseRes.status, 200);
  assert.equal(pauseRes.body.match.simulatorEnabled, false);
  assert.equal(isSimulatorRunning('demo'), false);

  const resumeRes = await request(app).post('/api/matches/demo/simulate').set(auth).send({ action: 'resume', speedMs: 60000 });
  assert.equal(resumeRes.status, 200);
  assert.equal(resumeRes.body.match.simulatorEnabled, true);
  assert.equal(isSimulatorRunning('demo'), true);

  const stopRes = await request(app).post('/api/matches/demo/simulate').set(auth).send({ action: 'stop' });
  assert.equal(stopRes.status, 200);
  assert.equal(stopRes.body.match.simulatorEnabled, false);
  assert.equal(isSimulatorRunning('demo'), false);

  const restartRes = await request(app).post('/api/matches/demo/simulate').set(auth).send({ action: 'restart' });
  assert.equal(restartRes.status, 200);
  assert.equal(restartRes.body.match.cycleId, 2);
  assert.equal(restartRes.body.match.currentSeq, 10);
  assert.equal(isSimulatorRunning('demo'), true);
  stopSimulatorLoop('demo');
});

test('Follow and Unfollow persist without duplicates and update followerCount accurately', async () => {
  const fan = await request(app).post('/api/auth/signup').send({
    name: 'Follow Fan',
    email: 'follow@example.com',
    password: 'Password123!',
  });
  const auth = { Authorization: `Bearer ${fan.body.token}` };

  const f1 = await request(app).post('/api/directory/follow').set(auth).send({ targetType: 'team', targetId: 'ind' });
  assert.equal(f1.status, 201);
  assert.equal(f1.body.followerCount, 1);

  // Duplicate follow does NOT increment followerCount again
  const fDup = await request(app).post('/api/directory/follow').set(auth).send({ targetType: 'team', targetId: 'ind' });
  assert.equal(fDup.status, 201);
  assert.equal(fDup.body.followerCount, 1);

  const uf = await request(app).post('/api/directory/unfollow').set(auth).send({ targetType: 'team', targetId: 'ind' });
  assert.equal(uf.status, 200);
  assert.equal(uf.body.following, false);
  assert.equal(uf.body.followerCount, 0);
});
