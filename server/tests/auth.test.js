import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-for-unit-tests-only';

const { createApp } = await import('../src/app.js');
const { User } = await import('../src/models/User.js');
const { requireAdmin, requireAuth } = await import('../src/middleware/auth.js');
const { connectDB, disconnectDB } = await import('../src/config/db.js');

const useRealDb = Boolean(process.env.MONGODB_TEST_URI);

let app;
let roleTestApp;
const memoryUsers = new Map();
const originals = {};

function makeUserDoc(data) {
  const doc = {
    _id: data._id || crypto.randomBytes(12).toString('hex'),
    name: data.name,
    email: data.email.toLowerCase(),
    passwordHash: data.passwordHash,
    role: data.role || 'fan',
    avatarUrl: data.avatarUrl || '',
    tokenVersion: data.tokenVersion || 0,
    createdAt: data.createdAt || new Date(),
    toSafeJSON() {
      return {
        id: this._id.toString(),
        name: this.name,
        email: this.email,
        role: this.role,
        avatarUrl: this.avatarUrl || '',
        createdAt: this.createdAt,
      };
    },
  };
  return doc;
}

before(async () => {
  if (useRealDb) {
    await connectDB(process.env.MONGODB_TEST_URI);
  } else {
    originals.findOne = User.findOne;
    originals.create = User.create;
    originals.findById = User.findById;
    originals.findByIdAndUpdate = User.findByIdAndUpdate;

    User.findOne = (query) => {
      const email = query.email?.toLowerCase();
      const found = [...memoryUsers.values()].find((u) => u.email === email) || null;
      const result = Promise.resolve(found);
      result.select = () => Promise.resolve(found);
      return result;
    };

    User.create = async (data) => {
      const email = data.email.toLowerCase();
      if ([...memoryUsers.values()].some((u) => u.email === email)) {
        const err = new Error('Duplicate key error');
        err.code = 11000;
        throw err;
      }
      const doc = makeUserDoc(data);
      memoryUsers.set(doc._id, doc);
      return doc;
    };

    User.findById = async (id) => memoryUsers.get(String(id)) || null;

    User.findByIdAndUpdate = async (id, update) => {
      const doc = memoryUsers.get(String(id));
      if (!doc) return null;
      if (update?.$inc?.tokenVersion) {
        doc.tokenVersion = (doc.tokenVersion || 0) + update.$inc.tokenVersion;
      }
      return doc;
    };
  }

  app = createApp();
  roleTestApp = express();
  roleTestApp.get('/api/_test/admin-only', requireAuth, requireAdmin, (_req, res) => {
    res.json({ ok: true });
  });
});

beforeEach(async () => {
  if (useRealDb) {
    await User.deleteMany({});
  } else {
    memoryUsers.clear();
  }
});

after(async () => {
  if (useRealDb) {
    await disconnectDB();
  } else {
    User.findOne = originals.findOne;
    User.create = originals.create;
    User.findById = originals.findById;
    User.findByIdAndUpdate = originals.findByIdAndUpdate;
  }
});

test('GET /api/health returns { status: "ok" }', async () => {
  const res = await request(app).get('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ok' });
});

test('POST /api/auth/signup creates a fan user even if client sends role: admin', async () => {
  const res = await request(app).post('/api/auth/signup').send({
    name: 'Test Fan',
    email: 'fan@example.com',
    password: 'Password123!',
    role: 'admin',
  });

  assert.equal(res.status, 201);
  assert.ok(res.body.token);
  assert.equal(res.body.user.email, 'fan@example.com');
  assert.equal(res.body.user.role, 'fan');
  assert.equal(res.body.user.passwordHash, undefined);

  const stored = await User.findOne({ email: 'fan@example.com' }).select('+passwordHash');
  assert.notEqual(stored.passwordHash, 'Password123!');
  assert.ok(await bcrypt.compare('Password123!', stored.passwordHash));
});

test('POST /api/auth/signup rejects duplicate email', async () => {
  await request(app).post('/api/auth/signup').send({
    name: 'First Fan',
    email: 'dup@example.com',
    password: 'Password123!',
  });

  const res = await request(app).post('/api/auth/signup').send({
    name: 'Second Fan',
    email: 'dup@example.com',
    password: 'Password123!',
  });

  assert.equal(res.status, 409);
});

test('POST /api/auth/login returns token and user for valid credentials', async () => {
  await request(app).post('/api/auth/signup').send({
    name: 'Login Fan',
    email: 'login@example.com',
    password: 'Password123!',
  });

  const bad = await request(app).post('/api/auth/login').send({
    email: 'login@example.com',
    password: 'WrongPassword',
  });
  assert.equal(bad.status, 401);

  const good = await request(app).post('/api/auth/login').send({
    email: 'login@example.com',
    password: 'Password123!',
  });
  assert.equal(good.status, 200);
  assert.ok(good.body.token);
  assert.equal(good.body.user.email, 'login@example.com');
});

test('POST /api/auth/logout invalidates the bearer token on the server', async () => {
  const signup = await request(app).post('/api/auth/signup').send({
    name: 'Logout Fan',
    email: 'logout@example.com',
    password: 'Password123!',
  });
  const token = signup.body.token;

  const beforeLogout = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${token}`);
  assert.equal(beforeLogout.status, 200);

  const logout = await request(app)
    .post('/api/auth/logout')
    .set('Authorization', `Bearer ${token}`);
  assert.equal(logout.status, 200);

  const afterLogout = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${token}`);
  assert.equal(afterLogout.status, 401);
});

test('Role enforcement blocks fans from admin routes and allows admins', async () => {
  const fanRes = await request(app).post('/api/auth/signup').send({
    name: 'Regular Fan',
    email: 'regular@example.com',
    password: 'Password123!',
  });

  const fanAttempt = await request(roleTestApp)
    .get('/api/_test/admin-only')
    .set('Authorization', `Bearer ${fanRes.body.token}`);
  assert.equal(fanAttempt.status, 403);

  const hash = await bcrypt.hash('AdminPass123!', 10);
  await User.create({
    name: 'Admin User',
    email: 'admin@example.com',
    passwordHash: hash,
    role: 'admin',
  });

  const adminLogin = await request(app).post('/api/auth/login').send({
    email: 'admin@example.com',
    password: 'AdminPass123!',
  });
  assert.equal(adminLogin.body.user.role, 'admin');

  const adminAttempt = await request(roleTestApp)
    .get('/api/_test/admin-only')
    .set('Authorization', `Bearer ${adminLogin.body.token}`);
  assert.equal(adminAttempt.status, 200);
  assert.deepEqual(adminAttempt.body, { ok: true });
});
