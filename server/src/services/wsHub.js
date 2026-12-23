import { WebSocket, WebSocketServer } from 'ws';
import { Ball } from '../models/Ball.js';

function formatBallMessage(b) {
  return {
    type: 'ball',
    matchId: b.matchId,
    cycleId: b.cycleId,
    seq: b.seq,
    innings: b.innings,
    over: b.over,
    ballInOver: b.ballInOver,
    isLegal: b.isLegal,
    batter: b.batter,
    bowler: b.bowler,
    runs: b.runs,
    runsOffBat: b.runsOffBat,
    extras: b.extras,
    isWicket: b.isWicket,
    wicket: b.wicket,
    commentary: b.commentary || '',
    scoreboard: b.scoreboard,
    statusText: b.statusText,
    phase: b.phase,
    target: b.target,
    createdAt: b.createdAt,
  };
}

function sendJson(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function createWsHub(server, options = {}) {
  const path = options.path || '/ws';
  const fetchBallsAfter =
    options.fetchBallsAfter ||
    (async (matchId, since) =>
      Ball.find({ matchId, seq: { $gt: since } })
        .sort({ seq: 1 })
        .lean());

  const wss = new WebSocketServer({ server, path });
  // Map<matchId, Set<ClientState>>
  const rooms = new Map();

  function getRoom(matchId) {
    let room = rooms.get(matchId);
    if (!room) {
      room = new Set();
      rooms.set(matchId, room);
    }
    return room;
  }

  function broadcastPresence(matchId) {
    const normalizedId = String(matchId).toLowerCase();
    broadcastToMatch(normalizedId, {
      type: 'presence',
      matchId: normalizedId,
      onlineCount: getOnlineCount(normalizedId),
    });
  }

  function removeClient(client) {
    const room = rooms.get(client.matchId);
    if (!room) return;
    room.delete(client);
    if (room.size === 0) {
      rooms.delete(client.matchId);
    } else {
      broadcastPresence(client.matchId);
    }
  }

  function deliverLive(client, event) {
    if (client.ws.readyState !== WebSocket.OPEN) return;

    if (client.replaying) {
      client.buffer.push(event);
      return;
    }

    if (event.type === 'ball' && typeof event.seq === 'number') {
      if (event.seq <= client.lastSentSeq) return;
      client.lastSentSeq = event.seq;
    }
    sendJson(client.ws, event);
  }

  function broadcastToMatch(matchId, event) {
    const normalizedId = String(matchId).toLowerCase();
    const room = rooms.get(normalizedId);
    if (!room || room.size === 0) return 0;

    let count = 0;
    for (const client of room) {
      deliverLive(client, event);
      count += 1;
    }
    return count;
  }

  function getOnlineCount(matchId) {
    const room = rooms.get(String(matchId).toLowerCase());
    return room ? room.size : 0;
  }

  wss.on('connection', async (ws, req) => {
    let matchId = 'demo';
    let since = 0;

    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      matchId = String(url.searchParams.get('matchId') || 'demo').trim().toLowerCase();
      const rawSince = url.searchParams.get('since');
      if (rawSince !== null && rawSince !== '') {
        const parsed = Number(rawSince);
        if (!Number.isFinite(parsed) || parsed < 0) {
          sendJson(ws, { type: 'error', message: 'Invalid "since" query parameter' });
          ws.close(1008, 'Invalid since');
          return;
        }
        since = Math.floor(parsed);
      }
    } catch {
      ws.close(1008, 'Invalid URL');
      return;
    }

    const client = {
      ws,
      matchId,
      replaying: true,
      buffer: [],
      lastSentSeq: since,
      isAlive: true,
    };

    getRoom(matchId).add(client);
    broadcastPresence(matchId);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('close', () => {
      removeClient(client);
    });

    ws.on('error', () => {
      removeClient(client);
    });

    try {
      const missedBalls = await fetchBallsAfter(matchId, since);

      if (ws.readyState !== WebSocket.OPEN) {
        removeClient(client);
        return;
      }

      // Send all missed balls strictly in order
      for (const ball of missedBalls) {
        if (ball.seq > client.lastSentSeq) {
          sendJson(ws, formatBallMessage(ball));
          client.lastSentSeq = ball.seq;
        }
      }

      // Drain any live events buffered during replay, preserving seq order & deduping
      const buffered = client.buffer.splice(0);
      buffered.sort((a, b) => {
        const aHasSeq = typeof a.seq === 'number';
        const bHasSeq = typeof b.seq === 'number';
        if (aHasSeq && bHasSeq) {
          if (a.seq !== b.seq) return a.seq - b.seq;
          if (a.type === 'ball' && b.type === 'commentary') return -1;
          if (a.type === 'commentary' && b.type === 'ball') return 1;
        }
        return 0;
      });
      for (const event of buffered) {
        if (event.type === 'ball' && typeof event.seq === 'number') {
          if (event.seq <= client.lastSentSeq) continue;
          client.lastSentSeq = event.seq;
        }
        sendJson(ws, event);
      }

      client.replaying = false;
    } catch (err) {
      client.replaying = false;
      sendJson(ws, { type: 'error', message: 'Failed to replay missed balls' });
    }
  });

  // Heartbeat to clean up dead sockets
  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.isAlive) {
          client.ws.terminate();
          removeClient(client);
          continue;
        }
        client.isAlive = false;
        client.ws.ping();
      }
    }
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  return {
    wss,
    broadcastToMatch,
    getOnlineCount,
    close: () =>
      new Promise((resolve) => {
        clearInterval(heartbeat);
        for (const ws of wss.clients) {
          ws.terminate();
        }
        wss.close(() => resolve());
      }),
  };
}
