import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { createWsHub } from '../src/services/wsHub.js';

function makeBall(seq, matchId = 'demo') {
  return {
    type: 'ball',
    matchId,
    cycleId: 1,
    seq,
    innings: 1,
    over: Math.floor((seq - 1) / 6),
    ballInOver: ((seq - 1) % 6) + 1,
    isLegal: true,
    batter: 'Virat Kohli',
    bowler: 'Mitchell Starc',
    runs: 1,
    runsOffBat: 1,
    extras: { type: 'none', runs: 0 },
    isWicket: false,
    wicket: null,
    scoreboard: { runs: seq, wickets: 0, legalBalls: seq, overs: `0.${seq % 6}`, runRate: 6 },
    createdAt: new Date().toISOString(),
  };
}

function waitForOpen(ws) {
  return new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
}

function collectMessages(ws, expectedCount, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const received = [];
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for ${expectedCount} messages (got ${received.length})`));
    }, timeoutMs);

    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.type === 'presence') return;
      received.push({ msg, at: Date.now() });
      if (received.length >= expectedCount) {
        clearTimeout(timer);
        resolve(received);
      }
    });
  });
}

test('WS buffers live balls during async replay, sends in strict seq order with no duplicates', async () => {
  const server = http.createServer();
  let releaseReplay;
  const replayGate = new Promise((r) => {
    releaseReplay = r;
  });

  const hub = createWsHub(server, {
    path: '/ws',
    fetchBallsAfter: async (_matchId, since) => {
      await replayGate;
      return [makeBall(1), makeBall(2), makeBall(3)].filter((b) => b.seq > since);
    },
  });

  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;

  try {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=1`);
    const collector = collectMessages(ws, 4);
    await waitForOpen(ws);

    // Emit live balls WHILE replay DB query is still blocked (including duplicate seq=3)
    hub.broadcastToMatch('demo', makeBall(3));
    hub.broadcastToMatch('demo', makeBall(4));
    hub.broadcastToMatch('demo', makeBall(5));

    // Now release the DB replay
    releaseReplay();

    const received = await collector;
    const seqs = received.map((r) => r.msg.seq);
    assert.deepEqual(seqs, [2, 3, 4, 5]);
    assert.ok(received.every((r) => r.msg.type === 'ball'));
    assert.equal(received[0].msg.ball, received[0].msg.ballInOver);
    assert.equal(received[0].msg.totalRuns, received[0].msg.runs);
    assert.equal(received[0].msg.totalWickets, received[0].msg.scoreboard.wickets);
    assert.deepEqual(
      Object.keys(received[0].msg).sort(),
      Object.keys(received[2].msg).sort(),
      'replayed and live balls expose the same public field contract'
    );
    ws.close();
  } finally {
    await hub.close();
    await new Promise((r) => server.close(r));
  }
});

test('WS removes a client that disconnects while its replay query is pending', async () => {
  const server = http.createServer();
  let releaseReplay;
  const replayGate = new Promise((resolve) => {
    releaseReplay = resolve;
  });
  const hub = createWsHub(server, {
    path: '/ws',
    fetchBallsAfter: async () => {
      await replayGate;
      return [makeBall(1)];
    },
  });

  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    await waitForOpen(ws);
    ws.close();
    releaseReplay();
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(hub.getOnlineCount('demo'), 0);
  } finally {
    releaseReplay();
    await hub.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('WS 50-client test verifies delivery < 1s, strict order, and reconnect replay', async () => {
  const server = http.createServer();
  const stored = [makeBall(1), makeBall(2), makeBall(3)];

  const hub = createWsHub(server, {
    path: '/ws',
    fetchBallsAfter: async (matchId, since) =>
      stored.filter((b) => b.matchId === matchId && b.seq > since),
  });

  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;

  try {
    const CLIENT_COUNT = 50;
    const clients = [];

    // Connect 50 clients with different since offsets to verify replay + live simultaneously
    for (let i = 0; i < CLIENT_COUNT; i += 1) {
      const since = i % 2 === 0 ? 0 : 2;
      const expectedReplay = stored.filter((b) => b.seq > since).length;
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=${since}`);
      const promise = collectMessages(ws, expectedReplay + 2, 3000);
      clients.push({ ws, since, promise });
    }

    await Promise.all(clients.map((c) => waitForOpen(c.ws)));
    assert.equal(hub.getOnlineCount('demo'), CLIENT_COUNT);

    // Broadcast 2 live balls and measure delivery latency
    const sendStart = Date.now();
    const b4 = makeBall(4);
    const b5 = makeBall(5);
    stored.push(b4, b5);
    hub.broadcastToMatch('demo', b4);
    hub.broadcastToMatch('demo', b5);

    const results = await Promise.all(clients.map((c) => c.promise));
    const maxLatencyMs = Math.max(...results.flatMap((list) => list.map((r) => r.at - sendStart)));

    assert.ok(maxLatencyMs < 1000, `Expected max delivery latency < 1000ms, got ${maxLatencyMs}ms`);

    for (let i = 0; i < CLIENT_COUNT; i += 1) {
      const expected = clients[i].since === 0 ? [1, 2, 3, 4, 5] : [3, 4, 5];
      assert.deepEqual(
        results[i].map((r) => r.msg.seq),
        expected
      );
      clients[i].ws.close();
    }
  } finally {
    await hub.close();
    await new Promise((r) => server.close(r));
  }
});
