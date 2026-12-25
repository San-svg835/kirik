function toPlainRecord(ball) {
  return typeof ball?.toObject === 'function'
    ? ball.toObject({ getters: false, virtuals: false })
    : ball || {};
}

export function formatBallEvent(ballInput) {
  const ball = toPlainRecord(ballInput);
  const matchState = ball.matchStateAfter || {};
  const event = {
    type: 'ball',
    matchId: ball.matchId,
    cycleId: ball.cycleId,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    isLegal: ball.isLegal,
    batter: ball.batter,
    bowler: ball.bowler,
    runs: ball.runs,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    isWicket: ball.isWicket,
    wicket: ball.wicket,
    scoreboard: ball.scoreboard,
    commentary: ball.commentary || '',
    createdAt: ball.createdAt,
  };

  const ballNumber = ball.ball ?? ball.ballInOver;
  if (ballNumber !== undefined) {
    event.ball = ballNumber;
    event.ballInOver = ballNumber;
  }

  const optionalFields = {
    batterRuns: ball.batterRuns,
    batterMilestones: ball.batterMilestones,
    totalRuns: ball.totalRuns ?? ball.runs,
    totalWickets: ball.totalWickets ?? ball.scoreboard?.wickets,
    dismissal: ball.dismissal !== undefined ? ball.dismissal : ball.wicket,
    currentPlayers: ball.currentPlayers ?? matchState.currentPlayers,
    oversLimit: ball.oversLimit ?? matchState.oversLimit,
    simulatorEnabled: ball.simulatorEnabled ?? matchState.simulatorEnabled,
    statusText: ball.statusText ?? matchState.statusText,
    phase: ball.phase ?? matchState.phase,
    target: ball.target ?? matchState.target,
  };

  for (const [key, value] of Object.entries(optionalFields)) {
    if (value !== undefined) event[key] = value;
  }

  return event;
}
