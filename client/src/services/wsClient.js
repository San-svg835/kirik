const CURSOR_KEY_PREFIX = 'krikbuzz:last-ball-seq:';

function resolveWsBaseUrl() {
  const configured = (import.meta.env?.VITE_WS_URL || '').trim();
  if (configured) return configured.replace(/\/$/, '');
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

function resolveStorage(storage) {
  if (storage !== undefined) return storage;
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export function readSequenceCursor(matchId, storage) {
  const target = resolveStorage(storage);
  if (!target?.getItem) return null;
  try {
    const raw = target.getItem(`${CURSOR_KEY_PREFIX}${String(matchId).toLowerCase()}`);
    if (raw === null || !/^(0|[1-9]\d*)$/.test(raw)) return null;
    const stored = Number(raw);
    return Number.isSafeInteger(stored) && stored >= 0 ? stored : null;
  } catch {
    return null;
  }
}

export function writeSequenceCursor(matchId, seq, storage) {
  const target = resolveStorage(storage);
  if (!target?.setItem || !Number.isSafeInteger(seq) || seq < 0) return false;
  try {
    target.setItem(`${CURSOR_KEY_PREFIX}${String(matchId).toLowerCase()}`, String(seq));
    return true;
  } catch {
    return false;
  }
}

export function createMatchSocket({
  matchId,
  initialSince = 0,
  onMessage,
  onStatusChange,
  onReconnect,
  storage,
  WebSocketConstructor = globalThis.WebSocket,
  maxSequence = Number.MAX_SAFE_INTEGER,
}) {
  let ws = null;
  let closedByUser = false;
  let hasConnected = false;
  const storedCursor = readSequenceCursor(matchId, storage);
  let lastSeq = Math.min(
    storedCursor ?? Math.max(0, Number(initialSince) || 0),
    Number.isSafeInteger(maxSequence) ? maxSequence : Number.MAX_SAFE_INTEGER
  );
  if (storedCursor !== null && lastSeq !== storedCursor) {
    writeSequenceCursor(matchId, lastSeq, storage);
  }
  let reconnectAttempt = 0;
  let reconnectTimer = null;
  let processing = Promise.resolve();
  const seenSeqs = new Set();

  function setStatus(status) {
    onStatusChange?.(status);
  }

  function scheduleReconnect() {
    if (closedByUser) return;
    const delay = Math.min(10000, 500 * 2 ** reconnectAttempt);
    reconnectAttempt += 1;
    setStatus('reconnecting');
    reconnectTimer = setTimeout(connect, delay);
  }

  function closeForReplay(socket, reason) {
    if (socket !== ws || socket.readyState !== WebSocketConstructor.OPEN) return;
    socket.close(4001, reason);
  }

  function connect() {
    if (closedByUser) return;
    setStatus(reconnectAttempt === 0 ? 'connecting' : 'reconnecting');

    const base = resolveWsBaseUrl();
    const url = `${base}?matchId=${encodeURIComponent(matchId)}&since=${encodeURIComponent(lastSeq)}`;
    const socket = new WebSocketConstructor(url);
    ws = socket;

    socket.onopen = () => {
      if (socket !== ws || closedByUser) return;
      reconnectAttempt = 0;
      setStatus('connected');
      if (hasConnected) {
        Promise.resolve(onReconnect?.()).catch((err) => {
          console.error(`[websocket ${matchId}] reconnect callback failed:`, err.message);
        });
      }
      hasConnected = true;
    };

    socket.onmessage = (event) => {
      processing = processing
        .then(async () => {
          if (closedByUser || socket !== ws || socket.readyState !== WebSocketConstructor.OPEN) {
            return;
          }

          let message;
          try {
            message = JSON.parse(event.data);
          } catch {
            return;
          }

          if (message.type === 'ball' && typeof message.seq === 'number') {
            if (!Number.isSafeInteger(message.seq) || message.seq < 1) {
              closeForReplay(socket, 'Invalid ball sequence');
              return;
            }
            if (seenSeqs.has(message.seq) || message.seq <= lastSeq) return;
            if (message.seq !== lastSeq + 1) {
              closeForReplay(socket, 'Sequence gap; reconnect to replay missed balls');
              return;
            }
          }

          const processed = await onMessage?.(message);
          if (message.type !== 'ball' || typeof message.seq !== 'number') return;
          if (processed === false) {
            closeForReplay(socket, 'Ball processing failed; reconnect to replay');
            return;
          }

          lastSeq = message.seq;
          seenSeqs.add(message.seq);
          if (seenSeqs.size > 500) {
            const oldest = seenSeqs.values().next().value;
            seenSeqs.delete(oldest);
          }
          writeSequenceCursor(matchId, lastSeq, storage);
        })
        .catch((err) => {
          console.error(`[websocket ${matchId}] message processing failed:`, err.message);
          closeForReplay(socket, 'Ball processing failed; reconnect to replay');
        });
    };

    socket.onerror = () => {
      // onclose schedules the retry.
    };

    socket.onclose = () => {
      if (socket !== ws) return;
      if (closedByUser) {
        setStatus('closed');
        return;
      }
      scheduleReconnect();
    };
  }

  connect();

  return {
    getLastSeq: () => lastSeq,
    close: () => {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
      setStatus('closed');
    },
  };
}
