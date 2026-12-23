import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-phase11';

const { createApp } = await import('../src/app.js');
const app = createApp();

test('GET /api/directory/matches filters sample matches and marks isSampleData: true', async () => {
  const all = await request(app).get('/api/directory/matches');
  assert.equal(all.status, 200);
  assert.equal(all.body.isSampleData, true);
  assert.ok(all.body.matches.length >= 3);

  const t20 = await request(app).get('/api/directory/matches?format=T20&status=upcoming');
  assert.equal(t20.status, 200);
  assert.ok(t20.body.matches.every((m) => m.format === 'T20' && m.status === 'upcoming'));
});

test('GET /api/directory/tournaments, teams, players and compare endpoints return sample data or Insufficient data', async () => {
  const tour = await request(app).get('/api/directory/tournaments/sample-ws-2026');
  assert.equal(tour.status, 200);
  assert.equal(tour.body.tournament.standings.length, 4);

  const team = await request(app).get('/api/directory/teams/ind');
  assert.equal(team.status, 200);
  assert.equal(team.body.team.shortName, 'IND');

  const player = await request(app).get('/api/directory/players/virat-kohli');
  assert.equal(player.status, 200);
  assert.equal(player.body.player.name, 'Virat Kohli');

  const cmpTeam = await request(app).get('/api/directory/compare?type=team&a=ind&b=aus');
  assert.equal(cmpTeam.status, 200);
  assert.equal(cmpTeam.body.headToHead.matches, 32);

  const cmpPlayers = await request(app).get('/api/directory/compare?type=batter&a=rohit-sharma&b=virat-kohli');
  assert.equal(cmpPlayers.status, 200);
  assert.match(cmpPlayers.body.message, /Insufficient data/i);
});
