import { WebSocket, WebSocketServer } from 'ws';
import { Ball } from '../models/Ball.js';
import { formatBallEvent } from './ballEvent.js';

const MAX_REPLAY_BUFFER_EVENTS = 1000;
const MAX_SOCKET_BUFFERED_BYTES = 1024 * 1024;
const REPLAY_BATCH_SIZE = 500;

function sendJson(ws, payload) {
  if (ws.readyState !== WebSocket.OPEN) return false;
  if (ws.bufferedAmount > MAX_SOCKET_BUFFERED_BYTES) {
    ws.close(1013, 'Client is too slow; reconnect to replay events');
    return false;
  }
  try {
    ws.send(JSON.stringify(payload), (error) => {
      if (error) {
        console.error('[websocket send error]', error.message);
        ws.terminate();
      }
    });
    return true;
  } catch (error) {
    console.error('[websocket send error]', error.message);
    ws.terminate();
    return false;
  }
}

export function createWsHub(server, options = {}) {
  const path = options.path || '/ws';
  const replayBatchSize = Math.max(1, Number(options.replayBatchSize) || REPLAY_BATCH_SIZE);
  const fetchBallsBatch =
    options.fetchBallsAfter ||
    (async (matchId, since, limit = replayBatchSize) =>
      Ball.find({ matchId, seq: { $gt: since } })
        .sort({ seq: 1 })
        .limit(limit)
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
      if (client.buffer.length >= MAX_REPLAY_BUFFER_EVENTS) {
        sendJson(client.ws, {
          type: 'error',
          message: 'Replay is taking too long; reconnect to resume from your last sequence',
        });
        client.ws.close(1013, 'Replay buffer exceeded');
        return;
      }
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
    const normalizedEvent =
      event?.type === 'ball' ? formatBallEvent(event) : event;

    let count = 0;
    for (const client of room) {
      deliverLive(client, normalizedEvent);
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
      let replayCursor = since;
      while (true) {
        const missedBalls = await fetchBallsBatch(matchId, replayCursor, replayBatchSize);

        if (ws.readyState !== WebSocket.OPEN) {
          removeClient(client);
          return;
        }

        // Send all missed balls strictly in order
        for (const ball of missedBalls) {
          if (ball.seq > client.lastSentSeq) {
            if (!sendJson(ws, formatBallEvent(ball))) {
              removeClient(client);
              return;
            }
            client.lastSentSeq = ball.seq;
          }
          if (ball.seq > replayCursor) {
            replayCursor = ball.seq;
          }
        }

        // Custom single-shot fetchBallsAfter options (used in tests) return all items in one call
        if (options.fetchBallsAfter || missedBalls.length < replayBatchSize) {
          break;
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
          if (!sendJson(ws, event)) {
            removeClient(client);
            return;
          }
          client.lastSentSeq = event.seq;
          continue;
        }
        if (!sendJson(ws, event)) {
          removeClient(client);
          return;
        }
      }

      client.replaying = false;
    } catch {
      client.replaying = false;
      sendJson(ws, { type: 'error', message: 'Failed to replay missed balls' });
      ws.close(1011, 'Replay failed; reconnect to retry');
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
