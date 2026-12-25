export function mergeChatMessages(current, incoming, matchId, limit = 100) {
  const normalizedMatchId = String(matchId || '').toLowerCase();
  const messagesById = new Map();

  for (const message of [...(current || []), ...(incoming || [])]) {
    if (!message?.id) continue;
    if (
      message.matchId &&
      String(message.matchId).toLowerCase() !== normalizedMatchId
    ) {
      continue;
    }
    messagesById.set(String(message.id), message);
  }

  return [...messagesById.values()]
    .sort((left, right) => {
      const leftTime = new Date(left.createdAt || 0).getTime();
      const rightTime = new Date(right.createdAt || 0).getTime();
      return leftTime - rightTime;
    })
    .slice(-Math.max(1, limit));
}
