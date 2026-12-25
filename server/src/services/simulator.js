import mongoose from 'mongoose';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import {
  DEMO_SQUADS,
  applyDeliveryToScore,
  createInitialInningsScore,
  getOverAndBall,
  isLegalDelivery,
  pickRandomDeliveryOutcome,
  shouldEndInnings,
} from './scoring.js';
import { scoreCompletedOver } from './predictionEngine.js';
import { buildTemplateCommentary, generateBallCommentary } from './commentary.js';
import { generateAndSaveInningsSummary } from './inningsSummary.js';
import { formatBallEvent } from './ballEvent.js';

const DEFAULT_INTERVAL_MS = 2500;
const LEASE_RENEW_INTERVAL_MS = 10000;
const timers = new Map();
const listeners = new Set();
const haltedMatches = new Set();
const commentaryInFlight = new Set();
const postProcessingInFlight = new Set();
let simulatorLeaseProvider = null;

export function isSimulatorRunning(matchId = 'demo') {
  return timers.has(String(matchId).toLowerCase());
}

export function setSimulatorLeaseProvider(provider) {
  simulatorLeaseProvider = typeof provider === 'function' ? provider : null;
}

export function onBallSimulated(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function emitEvent(event) {
  for (const cb of listeners) {
    try {
      cb(event);
    } catch (err) {
      console.error('[simulator listener error]', err.message);
    }
  }
}

function getCurrentPlayers(match, battingSquad, bowlingSquad) {
  return {
    striker: battingSquad.batters[match.batterIndex % battingSquad.batters.length] || '',
    nonStriker: battingSquad.batters[match.nonStrikerIndex % battingSquad.batters.length] || '',
    bowler: bowlingSquad.bowlers[match.bowlerIndex % bowlingSquad.bowlers.length] || '',
  };
}

function plainScores(scores = []) {
  return scores.map((score) =>
    typeof score.toObject === 'function' ? score.toObject() : { ...score }
  );
}

function captureMatchState(match, currentSeq, lastBallAt) {
  return {
    currentSeq,
    cycleId: match.cycleId,
    innings: match.innings,
    phase: match.phase,
    target: match.target,
    status: match.status,
    statusText: match.statusText,
    scores: plainScores(match.scores),
    batterIndex: match.batterIndex,
    nonStrikerIndex: match.nonStrikerIndex,
    nextBatterIndex: match.nextBatterIndex,
    bowlerIndex: match.bowlerIndex,
    currentPlayers: { ...match.currentPlayers },
    batterScoreCycleId: match.batterScoreCycleId,
    batterScoreInnings: match.batterScoreInnings,
    batterScores: (match.batterScores || []).map((entry) =>
      typeof entry.toObject === 'function' ? entry.toObject() : { ...entry }
    ),
    lastBallAt,
    oversLimit: match.oversLimit,
    simulatorEnabled: match.simulatorEnabled,
  };
}

async function reconcileMatchState(match) {
  const latestBall = await Ball.findOne({
    matchId: match.matchId,
    seq: { $gt: Number(match.currentSeq || 0) },
  })
    .sort({ seq: -1 })
    .lean();

  if (!latestBall || latestBall.seq <= Number(match.currentSeq || 0)) return false;

  const state = latestBall.matchStateAfter;
  if (!state || Number(state.currentSeq) !== Number(latestBall.seq)) {
    throw new Error(
      `Cannot safely recover ${match.matchId} after persisted ball ${latestBall.seq}; operator review is required`
    );
  }

  const wasManuallyCompleted =
    match.simulatorEnabled === false && match.phase === 'completed' && match.status === 'completed';
  for (const key of [
    'currentSeq',
    'cycleId',
    'innings',
    'phase',
    'target',
    'status',
    'statusText',
    'scores',
    'batterIndex',
    'nonStrikerIndex',
    'nextBatterIndex',
    'bowlerIndex',
    'currentPlayers',
    'batterScoreCycleId',
    'batterScoreInnings',
    'batterScores',
    'lastBallAt',
  ]) {
    if (state[key] !== undefined) match[key] = state[key];
  }

  if (wasManuallyCompleted) {
    match.phase = 'completed';
    match.status = 'completed';
  }
  match.simulatorEnabled = match.simulatorEnabled === false ? false : state.simulatorEnabled;
  match.markModified('scores');
  await match.save();
  console.warn(`[simulator ${match.matchId}] recovered persisted ball seq=${latestBall.seq}`);
  return true;
}

async function persistCommentary(ball, commentaryResult) {
  if (ball.commentary === commentaryResult.commentary) return;
  if (mongoose.connection.readyState !== 1 && Ball.updateOne === mongoose.Model.updateOne) {
    if (typeof ball.save === 'function') {
      ball.commentary = commentaryResult.commentary;
      await ball.save();
      return;
    }
    ball.commentary = commentaryResult.commentary;
    return;
  }

  const updated = await Ball.updateOne(
    { matchId: ball.matchId, seq: ball.seq },
    { $set: { commentary: commentaryResult.commentary } }
  );
  const updatedCount = updated?.matchedCount ?? updated?.modifiedCount;
  if (updatedCount === 0) {
    throw new Error(`Persisted ball ${ball.matchId}:${ball.seq} disappeared before commentary update`);
  }
}

function emitCommentary(ball, commentaryResult) {
  emitEvent({
    type: 'commentary',
    matchId: ball.matchId,
    cycleId: ball.cycleId,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    commentary: commentaryResult.commentary,
    source: commentaryResult.source,
  });
}

function scheduleCommentary(ball, payload, options) {
  if (commentaryInFlight.has(ball.matchId)) return;
  commentaryInFlight.add(ball.matchId);
  Promise.resolve()
    .then(() =>
      generateBallCommentary(payload, {
        aiFn: options.commentaryAiFn,
        timeoutMs: options.commentaryTimeoutMs,
      })
    )
    .then(async (result) => {
      if (result.source !== 'ai') return;
      await persistCommentary(ball, result);
      emitCommentary(ball, result);
    })
    .catch((err) => {
      console.error(`[commentary ${ball.matchId}:${ball.seq}] background update failed:`, err.message);
    })
    .finally(() => commentaryInFlight.delete(ball.matchId));
}

async function runPostProcessing(ball, match, options = {}) {
  if (options.shouldRun && !(await options.shouldRun())) {
    throw new Error(`Simulator ownership lost before processing ${ball.matchId}:${ball.seq}`);
  }

  if (ball.overCompleted || ball.inningsEnded) {
    try {
      const scoredResult = await scoreCompletedOver({
        matchId: ball.matchId,
        cycleId: ball.cycleId,
        innings: ball.innings,
        over: ball.over,
      });
      if (scoredResult.scored > 0) {
        emitEvent({
          type: 'leaderboard_update',
          matchId: ball.matchId,
          innings: ball.innings,
          over: ball.over,
          actualRuns: scoredResult.actualRuns,
          bucket: scoredResult.bucket,
          scoredCount: scoredResult.scored,
        });
      }
    } catch (err) {
      throw new Error(`prediction scoring failed: ${err.message}`);
    }
  }

  if (!ball.inningsEnded) return null;
  if (options.shouldRun && !(await options.shouldRun())) {
    throw new Error(`Simulator ownership lost before summarizing ${ball.matchId}:${ball.seq}`);
  }

  try {
    const summaryMatch = {
      ...(typeof match.toObject === 'function' ? match.toObject() : match),
      ...ball.matchStateAfter,
      matchId: ball.matchId,
      cycleId: ball.cycleId,
      innings: ball.innings,
    };
    const summary = await generateAndSaveInningsSummary(summaryMatch, ball.innings, {
      aiFn: options.summaryAiFn,
      timeoutMs: options.summaryTimeoutMs,
      balls: await Ball.find({
        matchId: ball.matchId,
        cycleId: ball.cycleId,
        innings: ball.innings,
      })
        .sort({ seq: 1 })
        .lean(),
    });
    emitEvent(summary);
    return summary;
  } catch (err) {
    throw new Error(`innings summary failed: ${err.message}`);
  }
}

function schedulePostProcessing(matchId, shouldRun) {
  if (postProcessingInFlight.has(matchId)) return;
  postProcessingInFlight.add(matchId);

  Promise.resolve()
    .then(async () => {
      while (true) {
        if (shouldRun && !(await shouldRun())) return;
        const pending = await Ball.findOne({
          matchId,
          postProcessingPending: true,
        })
          .sort({ seq: 1 })
          .lean();
        if (!pending || pending.postProcessingPending !== true) return;

        const match = await Match.findOne({ matchId });
        if (!match) throw new Error(`Match '${matchId}' not found during post-processing`);
        await runPostProcessing(pending, match, { shouldRun });
        if (shouldRun && !(await shouldRun())) return;
        await Ball.updateOne(
          { matchId, seq: pending.seq },
          { $set: { postProcessingPending: false } }
        );
      }
    })
    .catch((err) => {
      console.error(`[simulator ${matchId}] deferred post-processing failed:`, err.message);
    })
    .finally(() => postProcessingInFlight.delete(matchId));
}

const MATCH_PRESETS = {
  demo: {
    matchId: 'demo',
    title: 'India vs Australia — Live Demo T20',
    teamA: {
      name: DEMO_SQUADS.IND.name,
      shortName: DEMO_SQUADS.IND.shortName,
      flag: DEMO_SQUADS.IND.flag,
      playingXI: [...DEMO_SQUADS.IND.batters],
      substitutes: [],
    },
    teamB: {
      name: DEMO_SQUADS.AUS.name,
      shortName: DEMO_SQUADS.AUS.shortName,
      flag: DEMO_SQUADS.AUS.flag,
      playingXI: [...DEMO_SQUADS.AUS.batters],
      substitutes: [],
    },
    competition: 'Krikbuzz Live Demo Cup',
    venue: 'Krikbuzz Demo Arena',
  },
  'demo-2': {
    matchId: 'demo-2',
    title: 'England vs South Africa — Live T20',
    teamA: {
      name: DEMO_SQUADS.ENG.name,
      shortName: DEMO_SQUADS.ENG.shortName,
      flag: DEMO_SQUADS.ENG.flag,
      playingXI: [...DEMO_SQUADS.ENG.batters],
      substitutes: [],
    },
    teamB: {
      name: DEMO_SQUADS.SA.name,
      shortName: DEMO_SQUADS.SA.shortName,
      flag: DEMO_SQUADS.SA.flag,
      playingXI: [...DEMO_SQUADS.SA.batters],
      substitutes: [],
    },
    competition: 'Krikbuzz Champions Trophy',
    venue: 'Wanderers Live Ground',
  },
};

export async function ensureDemoMatch(targetId = 'demo') {
  const normalizedId = String(targetId || 'demo').toLowerCase();
  const preset = MATCH_PRESETS[normalizedId] || MATCH_PRESETS.demo;
  let match = await Match.findOne({ matchId: preset.matchId });
  if (!match) {
    match = await Match.create({
      matchId: preset.matchId,
      title: preset.title,
      teamA: preset.teamA,
      teamB: preset.teamB,
      format: 'T20',
      oversLimit: 20,
      gender: 'men',
      level: 'international',
      competition: preset.competition,
      season: '2026',
      venue: preset.venue,
      status: 'live',
      isDemo: true,
      isSampleData: true,
      cycleId: 1,
      currentSeq: 0,
      innings: 1,
      phase: 'playing',
      target: null,
      statusText: `${preset.teamA.name} won the toss and elected to bat first`,
      simulatorEnabled: true,
      scores: [createInitialInningsScore(1, preset.teamA.shortName, preset.teamB.shortName)],
      batterIndex: 0,
      nonStrikerIndex: 1,
      nextBatterIndex: 2,
      bowlerIndex: 0,
      currentPlayers: {
        striker: DEMO_SQUADS[preset.teamA.shortName].batters[0],
        nonStriker: DEMO_SQUADS[preset.teamA.shortName].batters[1],
        bowler: DEMO_SQUADS[preset.teamB.shortName].bowlers[0],
      },
    });
  } else {
    let lineupUpdated = false;
    for (const [teamKey, presetTeam] of [
      ['teamA', preset.teamA],
      ['teamB', preset.teamB],
    ]) {
      if (!match[teamKey].playingXI?.length) {
        match[teamKey].playingXI = [...presetTeam.playingXI];
        lineupUpdated = true;
      }
      if (!match[teamKey].substitutes) {
        match[teamKey].substitutes = [];
        lineupUpdated = true;
      }
    }

    const recovered = await reconcileMatchState(match);
    if (recovered) {
      lineupUpdated = true;
    }
    if (lineupUpdated) await match.save();
  }

  if (match.phase === 'playing') {
    const currentScore = match.scores.find((score) => score.innings === match.innings);
    const battingSquad =
      DEMO_SQUADS[currentScore?.battingTeam] ||
      DEMO_SQUADS[match.innings === 2 ? match.teamB.shortName : match.teamA.shortName];
    const bowlingSquad =
      DEMO_SQUADS[currentScore?.bowlingTeam] ||
      DEMO_SQUADS[match.innings === 2 ? match.teamA.shortName : match.teamB.shortName];
    if (battingSquad && bowlingSquad) {
      const currentPlayers = getCurrentPlayers(match, battingSquad, bowlingSquad);
      if (
        match.currentPlayers?.striker !== currentPlayers.striker ||
        match.currentPlayers?.nonStriker !== currentPlayers.nonStriker ||
        match.currentPlayers?.bowler !== currentPlayers.bowler
      ) {
        match.currentPlayers = currentPlayers;
        await match.save();
      }
    }
  }
  return match;
}

export async function advanceMatchOnce(matchId = 'demo', options = {}) {
  const normalizedId = String(matchId).toLowerCase();
  if (!options.shouldRun && simulatorLeaseProvider) {
    const lease = await simulatorLeaseProvider(normalizedId);
    if (!lease) {
      const err = new Error(`Simulator lease for '${normalizedId}' is unavailable`);
      err.status = 503;
      throw err;
    }
    try {
      return await advanceMatchOnceWithLease(normalizedId, {
        ...options,
        shouldRun: lease.renew,
      });
    } finally {
      await lease.release();
    }
  }
  return advanceMatchOnceWithLease(normalizedId, options);
}

async function advanceMatchOnceWithLease(matchId, options = {}) {
  const randomFn = options.randomFn || Math.random;
  const normalizedId = String(matchId).toLowerCase();
  const match = await Match.findOne({ matchId: normalizedId });
  if (!match) {
    const err = new Error(`Match '${normalizedId}' not found`);
    err.status = 404;
    throw err;
  }

  if (options.shouldRun && !(await options.shouldRun())) {
    return { aborted: true, match: match.toPublicJSON() };
  }
  await reconcileMatchState(match);
  if (options.isTick && match.simulatorEnabled === false) {
    await options.onDisabled?.();
    return { aborted: true, match: match.toPublicJSON() };
  }
  if (options.shouldRun && !(await options.shouldRun())) {
    return { aborted: true, match: match.toPublicJSON() };
  }

  // Handle innings break or completed match loop restarts automatically
  if (match.phase === 'innings_break') {
    match.innings = 2;
    match.phase = 'playing';
    match.status = 'live';
    match.batterIndex = 0;
    match.nonStrikerIndex = 1;
    match.nextBatterIndex = 2;
    match.bowlerIndex = 0;
    match.batterScoreCycleId = 0;
    match.batterScoreInnings = 0;
    match.batterScores = [];
    match.scores.push(createInitialInningsScore(2, match.teamB.shortName, match.teamA.shortName));
    match.statusText = `${match.teamB.name} need ${match.target} runs to win`;
    await match.save();
    emitEvent({ type: 'phase', matchId: match.matchId, phase: match.phase, innings: match.innings, cycleId: match.cycleId });
  } else if (match.phase === 'completed') {
    // Start a fresh cycle; NEVER reset currentSeq!
    match.cycleId += 1;
    match.innings = 1;
    match.phase = 'playing';
    match.target = null;
    match.status = 'live';
    match.scores = [createInitialInningsScore(1, match.teamA.shortName, match.teamB.shortName)];
    match.batterIndex = 0;
    match.nonStrikerIndex = 1;
    match.nextBatterIndex = 2;
    match.bowlerIndex = 0;
    match.statusText = `Cycle #${match.cycleId}: ${match.teamA.name} batting first`;
    await match.save();
    emitEvent({ type: 'cycle_restart', matchId: match.matchId, cycleId: match.cycleId });
  }

  const scoreIdx = match.scores.findIndex((s) => s.innings === match.innings);
  const currentScoreObj =
    scoreIdx >= 0
      ? match.scores[scoreIdx].toObject
        ? match.scores[scoreIdx].toObject()
        : { ...match.scores[scoreIdx] }
      : createInitialInningsScore(
          match.innings,
          match.innings === 1 ? match.teamA.shortName : match.teamB.shortName,
          match.innings === 1 ? match.teamB.shortName : match.teamA.shortName
        );

  const battingSquad = DEMO_SQUADS[currentScoreObj.battingTeam] || DEMO_SQUADS.IND;
  const bowlingSquad = DEMO_SQUADS[currentScoreObj.bowlingTeam] || DEMO_SQUADS.AUS;

  const outcome = options.outcome || pickRandomDeliveryOutcome(randomFn);
  const isLegal = isLegalDelivery(outcome.extras.type);
  const totalRuns = outcome.runsOffBat + outcome.extras.runs;
  const { over, ballInOver } = getOverAndBall(currentScoreObj.legalBalls, isLegal);

  const batter = battingSquad.batters[match.batterIndex % battingSquad.batters.length];
  const bowler = bowlingSquad.bowlers[match.bowlerIndex % bowlingSquad.bowlers.length];
  if (
    Number(match.batterScoreCycleId) !== match.cycleId ||
    Number(match.batterScoreInnings) !== match.innings
  ) {
    const previousRunsByBatter = new Map();
    if (currentScoreObj.runs > 0) {
      const previousBalls = await Ball.find({
        matchId: match.matchId,
        cycleId: match.cycleId,
        innings: match.innings,
      })
        .sort({ seq: 1 })
        .lean();
      for (const previousBall of previousBalls) {
        previousRunsByBatter.set(
          previousBall.batter,
          (previousRunsByBatter.get(previousBall.batter) || 0) +
            Number(previousBall.runsOffBat || 0)
        );
      }
    }
    match.batterScores = [...previousRunsByBatter].map(([name, runs]) => ({
      batter: name,
      runs,
    }));
    match.batterScoreCycleId = match.cycleId;
    match.batterScoreInnings = match.innings;
  }

  const batterScore = (match.batterScores || []).find((entry) => entry.batter === batter);
  const previousBatterRuns = Number(batterScore?.runs || 0);
  const batterRuns = previousBatterRuns + Number(outcome.runsOffBat || 0);
  const batterMilestones = [50, 100].filter(
    (milestone) => previousBatterRuns < milestone && batterRuns >= milestone
  );
  if (batterScore) {
    batterScore.runs = batterRuns;
  } else {
    match.batterScores.push({ batter, runs: batterRuns });
  }
  const fielder =
    outcome.isWicket && (outcome.wicketKind === 'caught' || outcome.wicketKind === 'runout' || outcome.wicketKind === 'stumped')
      ? bowlingSquad.batters[Math.floor(randomFn() * bowlingSquad.batters.length)]
      : null;

  const updatedScore = applyDeliveryToScore(currentScoreObj, {
    runsOffBat: outcome.runsOffBat,
    extras: outcome.extras,
    isWicket: outcome.isWicket,
  });

  const nextSeq = match.currentSeq + 1;

  // Update striker/non-striker/bowler indices
  if (outcome.isWicket) {
    match.batterIndex = match.nextBatterIndex;
    match.nextBatterIndex += 1;
  } else if (outcome.runsOffBat % 2 === 1) {
    const tmp = match.batterIndex;
    match.batterIndex = match.nonStrikerIndex;
    match.nonStrikerIndex = tmp;
  }

  // Over completed? Rotate strike and bowler
  const overCompleted = isLegal && updatedScore.legalBalls % 6 === 0;
  if (overCompleted) {
    const tmp = match.batterIndex;
    match.batterIndex = match.nonStrikerIndex;
    match.nonStrikerIndex = tmp;
    match.bowlerIndex = (match.bowlerIndex + 1) % bowlingSquad.bowlers.length;
  }

  // Persist updated score and seq
  if (scoreIdx >= 0) {
    match.scores[scoreIdx] = updatedScore;
  } else {
    match.scores.push(updatedScore);
  }
  match.currentSeq = nextSeq;
  match.lastBallAt = new Date();

  const endCheck = shouldEndInnings(
    updatedScore,
    match.oversLimit,
    match.innings === 2 ? match.target : null
  );
  match.currentPlayers = endCheck.ended
    ? { striker: '', nonStriker: '', bowler: '' }
    : getCurrentPlayers(match, battingSquad, bowlingSquad);

  if (endCheck.ended) {
    if (match.innings === 1) {
      match.target = updatedScore.runs + 1;
      match.phase = 'innings_break';
      match.statusText = `Innings break — ${match.teamB.name} need ${match.target} runs`;
    } else {
      match.phase = 'completed';
      match.status = 'completed';
      const firstScore = match.scores.find((s) => s.innings === 1)?.runs || 0;
      if (updatedScore.runs >= match.target) {
        const wktsLeft = 10 - updatedScore.wickets;
        match.statusText = `${match.teamB.name} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
      } else if (updatedScore.runs === firstScore) {
        match.statusText = 'Match tied!';
      } else {
        const margin = firstScore - updatedScore.runs;
        match.statusText = `${match.teamA.name} won by ${margin} run${margin === 1 ? '' : 's'}`;
      }
    }
  } else if (match.innings === 2 && match.target !== null) {
    const runsNeeded = Math.max(0, match.target - updatedScore.runs);
    const ballsLeft = Math.max(0, match.oversLimit * 6 - updatedScore.legalBalls);
    match.statusText = `${match.teamB.name} need ${runsNeeded} run${runsNeeded === 1 ? '' : 's'} in ${ballsLeft} ball${ballsLeft === 1 ? '' : 's'}`;
  } else {
    match.statusText = `${battingSquad.name} ${updatedScore.runs}/${updatedScore.wickets} (${updatedScore.overs} ov)`;
  }

  const lastBallAt = new Date();
  const inningsEnded = endCheck.ended;
  const matchStateAfter = captureMatchState(match, nextSeq, lastBallAt);
  const ballData = {
    matchId: match.matchId,
    cycleId: match.cycleId,
    seq: nextSeq,
    innings: match.innings,
    over,
    ballInOver,
    isLegal,
    batter,
    batterRuns,
    batterMilestones,
    bowler,
    runs: totalRuns,
    runsOffBat: outcome.runsOffBat,
    extras: outcome.extras,
    isWicket: outcome.isWicket,
    wicket: outcome.isWicket
      ? {
          kind: outcome.wicketKind,
          batterOut: batter,
          fielder,
        }
      : null,
    scoreboard: {
      runs: updatedScore.runs,
      wickets: updatedScore.wickets,
      legalBalls: updatedScore.legalBalls,
      overs: updatedScore.overs,
      runRate: updatedScore.runRate,
    },
    matchStateAfter,
    overCompleted,
    inningsEnded,
    postProcessingPending: overCompleted || inningsEnded,
  };
  ballData.commentary = buildTemplateCommentary(formatBallEvent(ballData));

  if (options.shouldRun && !(await options.shouldRun())) {
    return { aborted: true, match: match.toPublicJSON() };
  }
  const ball = await Ball.create(ballData);
  if (options.shouldRun && !(await options.shouldRun())) {
    throw new Error(`Simulator ownership lost after persisting ${match.matchId}:${nextSeq}`);
  }

  match.markModified('scores');
  await match.save();

  const payload = formatBallEvent(ball);

  if (options.isTick && haltedMatches.has(match.matchId)) {
    return { aborted: true, match: match.toPublicJSON() };
  }
  emitEvent(payload);

  let inningsSummary = null;
  let commentaryText = ball.commentary || '';
  let commentarySource = 'template';

  if (options.deferEnrichment) {
    scheduleCommentary(ball, payload, options);
    schedulePostProcessing(match.matchId, options.shouldRun);
  } else {
    try {
      const result = await generateBallCommentary(payload, {
        aiFn: options.commentaryAiFn,
        timeoutMs: options.commentaryTimeoutMs,
      });
      commentaryText = result.commentary;
      commentarySource = result.source;
      await persistCommentary(ball, result);
      emitCommentary(ball, result);
    } catch (err) {
      console.error(`[commentary ${match.matchId}:${ball.seq}] generation failed:`, err.message);
    }

    if (ball.postProcessingPending) {
      try {
        inningsSummary = await runPostProcessing(ball, match, options);
        await Ball.updateOne(
          { matchId: ball.matchId, seq: ball.seq },
          { $set: { postProcessingPending: false } }
        );
      } catch (err) {
        console.error(`[simulator ${match.matchId}:${ball.seq}] post-processing failed:`, err.message);
      }
    }
  }

  return {
    ball: { ...payload, commentary: commentaryText },
    commentary: commentaryText,
    commentarySource,
    inningsSummary,
    match: match.toPublicJSON(),
    overCompleted,
    inningsEnded: endCheck.ended,
  };
}

export function startSimulatorLoop(matchId = 'demo', intervalMs = DEFAULT_INTERVAL_MS, options = {}) {
  const normalizedId = String(matchId).toLowerCase();
  haltedMatches.delete(normalizedId);
  const previous = timers.get(normalizedId);
  if (previous) {
    clearInterval(previous.timer);
    if (previous.leaseTimer) clearInterval(previous.leaseTimer);
    previous.lease?.release().catch((err) => {
      console.error(`[simulator ${normalizedId}] lease release failed:`, err.message);
    });
  }

  const state = {
    timer: null,
    leaseTimer: null,
    lease: null,
    runningTick: false,
  };
  const leaseProvider = options.leaseProvider || simulatorLeaseProvider;

  async function ensureLease() {
    if (!leaseProvider) return true;
    if (state.lease && (await state.lease.renew())) return true;
    state.lease = await leaseProvider(normalizedId);
    if (!state.lease) {
      console.warn(`[simulator ${normalizedId}] waiting for distributed ownership lease`);
      return false;
    }
    const acquiredLease = state.lease;
    schedulePostProcessing(
      normalizedId,
      async () => state.lease === acquiredLease && (await acquiredLease.renew())
    );
    if (!state.leaseTimer) {
      state.leaseTimer = setInterval(async () => {
        try {
          if (!state.lease || !(await state.lease.renew())) {
            state.lease = null;
          }
        } catch (err) {
          state.lease = null;
          console.error(`[simulator ${normalizedId}] lease renewal failed:`, err.message);
        }
      }, LEASE_RENEW_INTERVAL_MS);
    }
    return true;
  }

  state.timer = setInterval(async () => {
    if (state.runningTick || haltedMatches.has(normalizedId)) return;
    state.runningTick = true;
    try {
      if (!(await ensureLease())) return;
      const tickLease = state.lease;
      await advanceMatchOnce(normalizedId, {
        ...options,
        isTick: true,
        deferEnrichment: true,
        onDisabled: options.onDisabled || (() => stopSimulatorLoop(normalizedId)),
        shouldRun: tickLease
          ? async () => state.lease === tickLease && (await tickLease.renew())
          : options.shouldRun,
      });
    } catch (err) {
      console.error(`[simulator ${normalizedId}] tick failed:`, err.message);
    } finally {
      state.runningTick = false;
    }
  }, Math.max(500, Number(intervalMs) || DEFAULT_INTERVAL_MS));

  timers.set(normalizedId, state);
}

export function stopSimulatorLoop(matchId = 'demo') {
  const normalizedId = String(matchId).toLowerCase();
  haltedMatches.add(normalizedId);
  const state = timers.get(normalizedId);
  if (state) {
    clearInterval(state.timer);
    if (state.leaseTimer) clearInterval(state.leaseTimer);
    timers.delete(normalizedId);
    return state.lease?.release().catch((err) => {
      console.error(`[simulator ${normalizedId}] lease release failed:`, err.message);
    });
  }
  return Promise.resolve();
}

export function emitSimulatorStatus(match, state = 'updated') {
  emitEvent({
    type: 'sim_status',
    matchId: match.matchId,
    state,
    simulatorEnabled: Boolean(match.simulatorEnabled),
    simulationSpeedMs: match.simulationSpeedMs || DEFAULT_INTERVAL_MS,
    status: match.status,
    phase: match.phase,
    innings: match.innings,
    statusText: match.statusText,
  });
}

export async function stopAllSimulators() {
  await Promise.all([...timers.keys()].map((id) => stopSimulatorLoop(id)));
}
