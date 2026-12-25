export function mergeRecentBallHistory(current, incoming, limit = 80) {
  const bySequence = new Map();

  for (const ball of [...(incoming || []), ...(current || [])]) {
    if (!Number.isSafeInteger(ball?.seq) || ball.seq < 1) continue;
    bySequence.set(ball.seq, ball);
  }

  return [...bySequence.values()]
    .sort((left, right) => left.seq - right.seq)
    .slice(-Math.max(1, limit));
}
