import http from 'node:http';
import { WebSocket } from 'ws';
import { createWsHub } from '../services/wsHub.js';

function parseArg(name, fallback) {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

const CLIENT_COUNT = Number(parseArg('clients', '50'));
const MATCH_ID = parseArg('match', 'demo');
const EXTERNAL_URL = parseArg('url', '');

function makeSampleBall(seq) {
  return {
    type: 'ball',
    matchId: MATCH_ID,
    cycleId: 1,
    seq,
    innings: 1,
    over: Math.floor((seq - 1) / 6),
    ballInOver: ((seq - 1) % 6) + 1,
    isLegal: true,
    batter: 'Virat Kohli',
    bowler: 'Mitchell Starc',
    runs: seq % 4 === 0 ? 4 : 1,
    runsOffBat: seq % 4 === 0 ? 4 : 1,
    extras: { type: 'none', runs: 0 },
    isWicket: false,
    wicket: null,
    scoreboard: { runs: seq, wickets: 0, legalBalls: seq, overs: `0.${seq % 6}`, runRate: 6 },
    createdAt: new Date().toISOString(),
  };
}

async function runSelfContained() {
  const server = http.createServer();
  const stored = [makeSampleBall(1), makeSampleBall(2), makeSampleBall(3)];

  const hub = createWsHub(server, {
    path: '/ws',
    fetchBallsAfter: async (id, since) => stored.filter((b) => b.matchId === id && b.seq > since),
  });

  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  const wsBase = `ws://127.0.0.1:${port}/ws`;

  const clients = [];
  for (let i = 0; i < CLIENT_COUNT; i += 1) {
    const since = i % 2 === 0 ? 0 : 2;
    const expected = since === 0 ? [1, 2, 3, 4, 5] : [3, 4, 5];
    const ws = new WebSocket(`${wsBase}?matchId=${MATCH_ID}&since=${since}`);
    const received = [];
    const done = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Client ${i} timed out`)), 5000);
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'presence') return;
        received.push({ msg, at: Date.now() });
        if (received.length >= expected.length) {
          clearTimeout(timer);
          resolve(received);
        }
      });
      ws.on('error', reject);
    });
    const opened = new Promise((r, rej) => {
      ws.once('open', r);
      ws.once('error', rej);
    });
    clients.push({ ws, since, expected, done, opened });
  }

  await Promise.all(clients.map((c) => c.opened));
  const startMs = Date.now();
  const b4 = makeSampleBall(4);
  const b5 = makeSampleBall(5);
  stored.push(b4, b5);
  hub.broadcastToMatch(MATCH_ID, b4);
  hub.broadcastToMatch(MATCH_ID, b5);

  const results = await Promise.all(clients.map((c) => c.done));
  let maxLatency = 0;
  let orderErrors = 0;
  for (let i = 0; i < clients.length; i += 1) {
    const seqs = results[i].map((r) => r.msg.seq);
    if (JSON.stringify(seqs) !== JSON.stringify(clients[i].expected)) {
      orderErrors += 1;
    }
    for (const item of results[i]) {
      maxLatency = Math.max(maxLatency, item.at - startMs);
    }
    clients[i].ws.close();
  }

  await hub.close();
  await new Promise((r) => server.close(r));

  console.log(
    JSON.stringify(
      {
        mode: 'self-contained',
        clients: CLIENT_COUNT,
        maxDeliveryLatencyMs: maxLatency,
        under1Second: maxLatency < 1000,
        orderErrors,
        passed: maxLatency < 1000 && orderErrors === 0,
      },
      null,
      2
    )
  );
  if (maxLatency >= 1000 || orderErrors > 0) process.exit(1);
}

async function runAgainstExternal(url) {
  console.log(`Connecting ${CLIENT_COUNT} clients to ${url}?matchId=${MATCH_ID}&since=0 ...`);
  const clients = [];
  for (let i = 0; i < CLIENT_COUNT; i += 1) {
    const ws = new WebSocket(`${url}?matchId=${MATCH_ID}&since=0`);
    const seqs = [];
    const opened = new Promise((r, rej) => {
      ws.once('open', r);
      ws.once('error', rej);
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball') seqs.push(msg.seq);
    });
    clients.push({ ws, seqs, opened });
  }
  await Promise.all(clients.map((c) => c.opened));
  console.log(`All ${CLIENT_COUNT} connected. Listening for 6 seconds...`);
  await new Promise((r) => setTimeout(r, 6000));
  let orderErrors = 0;
  for (const c of clients) {
    for (let i = 1; i < c.seqs.length; i += 1) {
      if (c.seqs[i] <= c.seqs[i - 1]) orderErrors += 1;
    }
    c.ws.close();
  }
  console.log({ mode: 'external', clients: CLIENT_COUNT, orderErrors, sampleReceived: clients[0].seqs.length });
  if (orderErrors > 0) process.exit(1);
}

if (EXTERNAL_URL) {
  runAgainstExternal(EXTERNAL_URL);
} else {
  runSelfContained();
}
