function resolveWsBaseUrl() {
  const configured = (import.meta.env.VITE_WS_URL || '').trim();
  if (configured) return configured.replace(/\/$/, '');
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

export function createMatchSocket({
  matchId,
  initialSince = 0,
  onMessage,
  onStatusChange,
}) {
  let ws = null;
  let closedByUser = false;
  let lastSeq = Math.max(0, Number(initialSince) || 0);
  let reconnectAttempt = 0;
  let reconnectTimer = null;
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

  function connect() {
    if (closedByUser) return;
    setStatus(reconnectAttempt === 0 ? 'connecting' : 'reconnecting');

    const base = resolveWsBaseUrl();
    const url = `${base}?matchId=${encodeURIComponent(matchId)}&since=${encodeURIComponent(lastSeq)}`;
    ws = new WebSocket(url);

    ws.onopen = () => {
      reconnectAttempt = 0;
      setStatus('connected');
    };

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        if (seenSeqs.has(msg.seq) || msg.seq <= lastSeq) {
          return; // Ignore duplicates strictly
        }
        seenSeqs.add(msg.seq);
        if (seenSeqs.size > 500) {
          // Bound memory while keeping lastSeq as the high-water mark
          const oldest = seenSeqs.values().next().value;
          seenSeqs.delete(oldest);
        }
        lastSeq = msg.seq;
      }

      onMessage?.(msg);
    };

    ws.onerror = () => {
      // onclose will trigger reconnect
    };

    ws.onclose = () => {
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
