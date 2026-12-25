import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMatchSocket,
  readSequenceCursor,
  writeSequenceCursor,
} from '../src/services/wsClient.js';
import { mergeChatMessages } from '../src/services/chatMessages.js';
import { mergeRecentBallHistory } from '../src/services/ballHistory.js';

class FakeWebSocket {
  static OPEN = 1;
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = 0;
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => {
      this.readyState = FakeWebSocket.OPEN;
      this.onopen?.();
    });
  }

  sendMessage(message) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.();
  }
}

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

function nextTurn() {
  return new Promise((resolve) => setImmediate(resolve));
}

test('sequence cursors distinguish missing, stored, and invalid values', () => {
  const storage = createStorage();
  assert.equal(readSequenceCursor('demo', storage), null);
  assert.equal(writeSequenceCursor('DEMO', 17, storage), true);
  assert.equal(readSequenceCursor('demo', storage), 17);
  storage.setItem('krikbuzz:last-ball-seq:demo', 'not-a-sequence');
  assert.equal(readSequenceCursor('demo', storage), null);
});

test('WebSocket advances the cursor only after successful callback processing', async () => {
  globalThis.window = { location: { protocol: 'http:', host: 'localhost:5173' } };
  FakeWebSocket.instances = [];
  const storage = createStorage();
  const handled = [];
  const client = createMatchSocket({
    matchId: 'demo',
    initialSince: 0,
    storage,
    WebSocketConstructor: FakeWebSocket,
    onMessage: async (message) => {
      handled.push(message.seq);
      return message.seq === 1;
    },
  });

  try {
    await nextTurn();
    const socket = FakeWebSocket.instances[0];
    socket.sendMessage({ type: 'ball', seq: 1 });
    socket.sendMessage({ type: 'ball', seq: 1 });
    await nextTurn();
    await nextTurn();
    assert.deepEqual(handled, [1]);
    assert.equal(client.getLastSeq(), 1);
    assert.equal(readSequenceCursor('demo', storage), 1);

    socket.sendMessage({ type: 'ball', seq: 2 });
    await nextTurn();
    await nextTurn();
    assert.deepEqual(handled, [1, 2]);
    assert.equal(client.getLastSeq(), 1);
    assert.equal(readSequenceCursor('demo', storage), 1);
  } finally {
    client.close();
  }
});

test('reconnect reuses the persisted sequence cursor and refreshes chat history', async () => {
  globalThis.window = { location: { protocol: 'http:', host: 'localhost:5173' } };
  FakeWebSocket.instances = [];
  const storage = createStorage();
  writeSequenceCursor('demo', 4, storage);
  let reconnects = 0;
  const client = createMatchSocket({
    matchId: 'demo',
    initialSince: 0,
    maxSequence: 3,
    storage,
    WebSocketConstructor: FakeWebSocket,
    onReconnect: async () => {
      reconnects += 1;
    },
  });

  try {
    await nextTurn();
    assert.match(FakeWebSocket.instances[0].url, /since=3$/);
    assert.equal(readSequenceCursor('demo', storage), 3);
    FakeWebSocket.instances[0].close();
    await new Promise((resolve) => setTimeout(resolve, 550));
    assert.equal(FakeWebSocket.instances.length, 2);
    assert.equal(reconnects, 1);
  } finally {
    client.close();
  }
});

test('WebSocket rejects sequence gaps without advancing the replay cursor', async () => {
  globalThis.window = { location: { protocol: 'http:', host: 'localhost:5173' } };
  FakeWebSocket.instances = [];
  const storage = createStorage();
  let handledCount = 0;
  const client = createMatchSocket({
    matchId: 'demo',
    initialSince: 0,
    storage,
    WebSocketConstructor: FakeWebSocket,
    onMessage: async () => {
      handledCount += 1;
      return true;
    },
  });

  try {
    await nextTurn();
    FakeWebSocket.instances[0].sendMessage({ type: 'ball', seq: 2 });
    await nextTurn();
    assert.equal(handledCount, 0);
    assert.equal(client.getLastSeq(), 0);
    assert.equal(readSequenceCursor('demo', storage), null);
  } finally {
    client.close();
  }
});

test('chat history merges by id, sorts chronologically, and filters other matches', () => {
  const merged = mergeChatMessages(
    [{ id: '2', matchId: 'demo', text: 'newer', createdAt: '2026-01-02T00:00:00Z' }],
    [
      { id: '1', matchId: 'demo', text: 'older', createdAt: '2026-01-01T00:00:00Z' },
      { id: '2', matchId: 'demo', text: 'updated', createdAt: '2026-01-02T00:00:00Z' },
      { id: '3', matchId: 'other', text: 'wrong match', createdAt: '2026-01-03T00:00:00Z' },
    ],
    'demo'
  );

  assert.deepEqual(
    merged.map((message) => [message.id, message.text]),
    [['1', 'older'], ['2', 'updated']]
  );
});

test('recent ball history merges REST replay with live events and keeps only the newest sequence window', () => {
  const merged = mergeRecentBallHistory(
    [{ seq: 5, commentary: 'live update' }, { seq: 6 }],
    [{ seq: 3 }, { seq: 4 }, { seq: 5, commentary: 'stored copy' }, { seq: 0 }],
    3
  );

  assert.deepEqual(merged, [
    { seq: 4 },
    { seq: 5, commentary: 'live update' },
    { seq: 6 },
  ]);
});
