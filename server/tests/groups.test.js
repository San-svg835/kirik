import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-for-unit-tests-only';

const { createApp } = await import('../src/app.js');
const { Group } = await import('../src/models/Group.js');
const { GroupMessage } = await import('../src/models/GroupMessage.js');
const { User } = await import('../src/models/User.js');
const { signToken } = await import('../src/middleware/auth.js');

const app = createApp();
const users = new Map();
const groups = new Map();
const deletedMessageGroups = [];
const originals = {
  userFindById: User.findById,
  groupFindById: Group.findById,
  groupMessageDeleteMany: GroupMessage.deleteMany,
};

function makeUser(id, name) {
  return { _id: id, name, role: 'fan', tokenVersion: 0 };
}

function makeGroup(id, admin, members) {
  const group = {
    _id: id,
    adminId: admin._id,
    adminName: admin.name,
    members: members.map((member) => ({ userId: member._id, name: member.name })),
    async save() {},
    async deleteOne() {
      groups.delete(id);
    },
    toPublicJSON(currentUserId) {
      return {
        id: this._id,
        adminId: String(this.adminId),
        adminName: this.adminName,
        members: this.members.map((member) => ({
          userId: String(member.userId),
          name: member.name,
        })),
        memberCount: this.members.length,
        isMember: this.members.some(
          (member) => String(member.userId) === String(currentUserId)
        ),
        isAdmin: String(this.adminId) === String(currentUserId),
      };
    },
  };
  groups.set(id, group);
  return group;
}

function withAuth(user) {
  return { Authorization: `Bearer ${signToken(user)}` };
}

before(() => {
  User.findById = async (id) => users.get(String(id)) || null;
  Group.findById = async (id) => groups.get(String(id)) || null;
  GroupMessage.deleteMany = async (query) => {
    deletedMessageGroups.push(String(query.groupId));
  };
});

beforeEach(() => {
  users.clear();
  groups.clear();
  deletedMessageGroups.length = 0;
});

after(() => {
  User.findById = originals.userFindById;
  Group.findById = originals.groupFindById;
  GroupMessage.deleteMany = originals.groupMessageDeleteMany;
});

test('leaving as group admin hands administration to a remaining member', async () => {
  const admin = makeUser('aaaaaaaaaaaaaaaaaaaaaaaa', 'Admin');
  const nextAdmin = makeUser('bbbbbbbbbbbbbbbbbbbbbbbb', 'Next Admin');
  const groupId = 'cccccccccccccccccccccccc';
  users.set(admin._id, admin);
  makeGroup(groupId, admin, [admin, nextAdmin]);

  const response = await request(app)
    .post(`/api/groups/${groupId}/leave`)
    .set(withAuth(admin));

  assert.equal(response.status, 200);
  assert.equal(response.body.group.adminId, nextAdmin._id);
  assert.equal(response.body.group.adminName, nextAdmin.name);
  assert.equal(response.body.group.isMember, false);
  assert.deepEqual(response.body.group.members, [{ userId: nextAdmin._id, name: nextAdmin.name }]);
});

test('leaving as the final member deletes the group and its messages', async () => {
  const admin = makeUser('aaaaaaaaaaaaaaaaaaaaaaaa', 'Admin');
  const groupId = 'cccccccccccccccccccccccc';
  users.set(admin._id, admin);
  makeGroup(groupId, admin, [admin]);

  const response = await request(app)
    .post(`/api/groups/${groupId}/leave`)
    .set(withAuth(admin));

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { group: null, deleted: true });
  assert.equal(groups.has(groupId), false);
  assert.deepEqual(deletedMessageGroups, [groupId]);
});
