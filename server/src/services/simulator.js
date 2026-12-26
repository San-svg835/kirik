import mongoose from 'mongoose';
import { performance } from 'node:perf_hooks';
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
const DEMO_MAX_INTERVAL_MS = 3000;
const LEASE_RENEW_INTERVAL_MS = 10000;
const BACKGROUND_TASK_CONCURRENCY = 4;
const MAX_BACKGROUND_QUEUE_SIZE = 32;
const COMMENTARY_BACKGROUND_TIMEOUT_MS = 10000;
const POST_PROCESSING_BACKGROUND_TIMEOUT_MS = 30000;
const TIMING_LOG_INTERVAL_MS = 60000;
const FAILURE_LOG_INTERVAL_MS = 30000;
const systemScheduler = {
  now: () => performance.now(),
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (timer) => clearTimeout(timer),
  setInterval: (callback, delayMs) => setInterval(callback, delayMs),
  clearInterval: (timer) => clearInterval(timer),
};
const timers = new Map();
const listeners = new Set();
const haltedMatches = new Set();
const activeTickMatches = new Set();
const matchLocks = new Map();
const activeCommentaryMatches = new Set();
const activePostProcessingMatches = new Set();
const backgroundQueue = [];
const backgroundTaskKeys = new Set();
const lastCommentaryScheduledSeq = new Map();
const pendingBallBroadcasts = new Map();
let activeBackgroundTasks = 0;
let simulatorLeaseProvider = null;

export function isSimulatorRunning(matchId = 'demo') {
  return timers.has(String(matchId).toLowerCase());
}

export function normalizeSimulationInterval(
  matchId = 'demo',
  rawSpeedMs,
  fallbackMs = DEFAULT_INTERVAL_MS
) {
  const normalizedId = String(matchId || 'demo').toLowerCase();
  const safeFallback =
    Number.isFinite(Number(fallbackMs)) && Number(fallbackMs) >= 500
      ? normalizedId === 'demo'
        ? Math.min(DEMO_MAX_INTERVAL_MS, Number(fallbackMs))
        : Math.min(10000, Number(fallbackMs))
      : DEFAULT_INTERVAL_MS;
  const parsed = Number(rawSpeedMs);
  if (!Number.isFinite(parsed) || parsed < 500) {
    return safeFallback;
  }
  if (normalizedId === 'demo' && parsed > DEMO_MAX_INTERVAL_MS) {
    return safeFallback;
  }
  return Math.min(10000, parsed);
}

function withMatchLock(matchId, fn) {
  const normalizedId = String(matchId || 'demo').toLowerCase();
  const prev = matchLocks.get(normalizedId) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  matchLocks.set(normalizedId, chained);

  return prev.then(fn).finally(() => {
    release();
    if (matchLocks.get(normalizedId) === chained) {
      matchLocks.delete(normalizedId);
    }
  });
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

function retainPendingBallBroadcast(ball) {
  let pending = pendingBallBroadcasts.get(ball.matchId);
  if (!pending) {
    pending = new Map();
    pendingBallBroadcasts.set(ball.matchId, pending);
  }
  pending.set(ball.seq, ball);
}

function emitPersistedBall(ball) {
  emitEvent(formatBallEvent(ball));
  const pending = pendingBallBroadcasts.get(ball.matchId);
  pending?.delete(ball.seq);
  if (pending?.size === 0) pendingBallBroadcasts.delete(ball.matchId);
}

function emitPendingBallBroadcasts(match) {
  const pending = pendingBallBroadcasts.get(match.matchId);
  if (!pending) return;
  const confirmedSeq = Number(match.currentSeq || 0);
  for (const [seq, ball] of [...pending.entries()].sort((a, b) => a[0] - b[0])) {
    if (seq <= confirmedSeq) emitPersistedBall(ball);
  }
}

function resolveScheduler(scheduler) {
  return scheduler && typeof scheduler.now === 'function'
    ? {
        now: scheduler.now.bind(scheduler),
        setTimeout: scheduler.setTimeout?.bind(scheduler) || systemScheduler.setTimeout,
        clearTimeout: scheduler.clearTimeout?.bind(scheduler) || systemScheduler.clearTimeout,
        setInterval: scheduler.setInterval?.bind(scheduler) || systemScheduler.setInterval,
        clearInterval: scheduler.clearInterval?.bind(scheduler) || systemScheduler.clearInterval,
      }
    : systemScheduler;
}

function reportBackgroundTask(task, state, error) {
  const record = {
    event: 'simulator_background_task',
    state,
    kind: task.kind,
    matchId: task.matchId,
    ...(task.seq !== undefined ? { seq: task.seq } : {}),
    active: activeBackgroundTasks,
    queued: backgroundQueue.length,
    ...(error ? { error: error.message || String(error) } : {}),
  };

  try {
    task.onMetrics?.(record);
  } catch (callbackError) {
    console.error(JSON.stringify({
      event: 'simulator_background_metrics_callback_failure',
      matchId: task.matchId,
      error: callbackError.message,
    }));
  }

  if (
    state === 'failed' ||
    state === 'timed_out' ||
    state === 'queue_full' ||
    state === 'provider_fallback'
  ) {
    console.error(JSON.stringify(record));
  }
}

function taskCanStart(task) {
  return task.kind === 'commentary'
    ? !activeCommentaryMatches.has(task.matchId)
    : !activePostProcessingMatches.has(task.matchId);
}

function pumpBackgroundQueue() {
  while (activeBackgroundTasks < BACKGROUND_TASK_CONCURRENCY) {
    const index = backgroundQueue.findIndex(taskCanStart);
    if (index < 0) return;
    const [task] = backgroundQueue.splice(index, 1);
    activeBackgroundTasks += 1;
    if (task.kind === 'commentary') activeCommentaryMatches.add(task.matchId);
    else activePostProcessingMatches.add(task.matchId);
    reportBackgroundTask(task, 'started');

    let timedOut = false;
    const timeout = task.scheduler.setTimeout(() => {
      timedOut = true;
      reportBackgroundTask(task, 'timed_out', new Error(`Exceeded ${task.timeoutMs}ms`));
    }, task.timeoutMs);

    Promise.resolve()
      .then(task.run)
      .then(() => reportBackgroundTask(task, timedOut ? 'finished_after_timeout' : 'completed'))
      .catch((err) => reportBackgroundTask(task, 'failed', err))
      .finally(() => {
        task.scheduler.clearTimeout(timeout);
        backgroundTaskKeys.delete(task.key);
        if (task.kind === 'commentary') activeCommentaryMatches.delete(task.matchId);
        else activePostProcessingMatches.delete(task.matchId);
        activeBackgroundTasks -= 1;
        pumpBackgroundQueue();
      });
  }
}

function enqueueBackgroundTask(task) {
  if (backgroundTaskKeys.has(task.key)) return false;
  if (backgroundQueue.length >= MAX_BACKGROUND_QUEUE_SIZE) {
    reportBackgroundTask(task, 'queue_full', new Error('Background queue is full'));
    return false;
  }
  backgroundTaskKeys.add(task.key);
  backgroundQueue.push(task);
  reportBackgroundTask(task, 'queued');
  pumpBackgroundQueue();
  return true;
}

function cancelQueuedBackgroundTasks(matchId) {
  for (let index = backgroundQueue.length - 1; index >= 0; index -= 1) {
    const task = backgroundQueue[index];
    if (task.matchId !== matchId) continue;
    backgroundQueue.splice(index, 1);
    backgroundTaskKeys.delete(task.key);
    reportBackgroundTask(task, 'cancelled');
  }
}

function roundMetric(value) {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
}

function recordTickMetrics(state, timing, outcome, error) {
  const now = state.scheduler.now();
  const metrics = state.metrics;
  metrics.skippedTicks += timing.missedDeadlines || 0;
  if (outcome === 'skipped') metrics.skippedTicks += 1;
  if (outcome === 'failed') metrics.failedTicks += 1;
  if (outcome === 'completed') metrics.completedTicks += 1;

  if (timing.ballPersistedAtMonotonicMs !== undefined) {
    metrics.timeBetweenPersistedBallsMs =
      state.lastPersistedAtMonotonicMs === null
        ? null
        : roundMetric(timing.ballPersistedAtMonotonicMs - state.lastPersistedAtMonotonicMs);
    state.lastPersistedAtMonotonicMs = timing.ballPersistedAtMonotonicMs;
  }

  metrics.scheduledTickAtMonotonicMs = roundMetric(timing.scheduledAtMonotonicMs);
  metrics.actualTickStartAtMonotonicMs = roundMetric(timing.actualStartAtMonotonicMs);
  metrics.startDelayMs = roundMetric(
    timing.actualStartAtMonotonicMs - timing.scheduledAtMonotonicMs
  );
  metrics.ballPersistenceDurationMs = roundMetric(timing.ballPersistenceDurationMs);
  metrics.matchUpdateDurationMs = roundMetric(timing.matchUpdateDurationMs);
  metrics.broadcastDurationMs = roundMetric(timing.broadcastDurationMs);
  if (metrics.timeBetweenPersistedBallsMs !== null) {
    metrics.lastRecordedInterBallMs = metrics.timeBetweenPersistedBallsMs;
  }

  const record = {
    event: 'simulator_timing',
    matchId: state.matchId,
    outcome,
    ...(timing.ballSeq !== undefined ? { ballSeq: timing.ballSeq } : {}),
    scheduledTickTime: timing.scheduledTickTime,
    actualTickStartTime: timing.actualTickStartTime,
    scheduledTickAtMonotonicMs: metrics.scheduledTickAtMonotonicMs,
    actualTickStartAtMonotonicMs: metrics.actualTickStartAtMonotonicMs,
    startDelayMs: metrics.startDelayMs,
    ballPersistenceDurationMs: metrics.ballPersistenceDurationMs,
    matchUpdateDurationMs: metrics.matchUpdateDurationMs,
    broadcastDurationMs: metrics.broadcastDurationMs,
    timeBetweenPersistedBallsMs: metrics.lastRecordedInterBallMs ?? null,
    skippedTicks: metrics.skippedTicks,
    failedTicks: metrics.failedTicks,
    completedTicks: metrics.completedTicks,
    ...(error ? { error: error.message || String(error) } : {}),
  };

  try {
    state.options.onTiming?.(record);
  } catch (callbackError) {
    console.error(JSON.stringify({
      event: 'simulator_timing_callback_failure',
      matchId: state.matchId,
      error: callbackError.message,
    }));
  }

  if (
    outcome === 'failed' &&
    (state.lastFailureLogAt === null || now - state.lastFailureLogAt >= FAILURE_LOG_INTERVAL_MS)
  ) {
    state.lastFailureLogAt = now;
    console.error(JSON.stringify(record));
  }
  if (now - state.lastMetricsLogAt >= TIMING_LOG_INTERVAL_MS) {
    state.lastMetricsLogAt = now;
    console.info(JSON.stringify(record));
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

  if (!latestBall || latestBall.seq <= Number(match.currentSeq || 0)) return null;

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
  return latestBall;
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
  const previousSeq = lastCommentaryScheduledSeq.get(ball.matchId) || 0;
  if (!Number.isSafeInteger(ball.seq) || ball.seq <= previousSeq) return;

  const task = {
    key: `commentary:${ball.matchId}:${ball.seq}`,
    kind: 'commentary',
    matchId: ball.matchId,
    seq: ball.seq,
    timeoutMs: Number(options.commentaryTaskTimeoutMs) || COMMENTARY_BACKGROUND_TIMEOUT_MS,
    scheduler: resolveScheduler(options.scheduler),
    onMetrics: options.onBackgroundMetrics,
    run: async () => {
      const result = await generateBallCommentary(payload, {
        aiFn: options.commentaryAiFn,
        timeoutMs: options.commentaryTimeoutMs,
        onAiError: (err) => reportBackgroundTask(task, 'provider_fallback', err),
      });
      if (result.source !== 'ai') return;
      await persistCommentary(ball, result);
      emitCommentary(ball, result);
    },
  };

  if (enqueueBackgroundTask(task)) {
    lastCommentaryScheduledSeq.set(ball.matchId, ball.seq);
  }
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

function schedulePostProcessing(matchId, shouldRun, options = {}) {
  const task = {
    key: `post-processing:${matchId}`,
    kind: 'post_processing',
    matchId,
    timeoutMs: Number(options.postProcessingTaskTimeoutMs) || POST_PROCESSING_BACKGROUND_TIMEOUT_MS,
    scheduler: resolveScheduler(options.scheduler),
    onMetrics: options.onBackgroundMetrics,
    run: async () => {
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
        await runPostProcessing(pending, match, { ...options, shouldRun });
        if (shouldRun && !(await shouldRun())) return;
        const updated = await Ball.updateOne(
          { matchId, seq: pending.seq },
          { $set: { postProcessingPending: false } }
        );
        const matchedCount = updated?.matchedCount ?? updated?.n;
        if (matchedCount === 0) {
          throw new Error(`Pending ball ${matchId}:${pending.seq} disappeared during post-processing`);
        }
      }
    },
  };
  enqueueBackgroundTask(task);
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
  return withMatchLock(normalizedId, async () => {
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
  });
}

async function advanceMatchOnceWithLease(matchId, options = {}) {
  const randomFn = options.randomFn || Math.random;
  const scheduler = resolveScheduler(options.scheduler);
  const timing = options.timing || {};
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
  const recoveredBall = await reconcileMatchState(match);
  if (recoveredBall) emitPersistedBall(recoveredBall);
  emitPendingBallBroadcasts(match);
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
  const ballPersistenceStartedAt = scheduler.now();
  let ball;
  try {
    ball = await Ball.create(ballData);
  } finally {
    timing.ballPersistenceDurationMs = scheduler.now() - ballPersistenceStartedAt;
  }
  timing.ballPersistedAtMonotonicMs = scheduler.now();
  timing.ballSeq = ball.seq;
  if (options.shouldRun && !(await options.shouldRun())) {
    throw new Error(`Simulator ownership lost after persisting ${match.matchId}:${nextSeq}`);
  }

  const matchUpdateStartedAt = scheduler.now();
  const expectedPrevSeq = Number(match.currentSeq || 0);
  match.currentSeq = nextSeq;
  match.markModified('scores');
  try {
    if (mongoose.connection.readyState === 1) {
      const casUpdated = await Match.findOneAndUpdate(
        { matchId: match.matchId, currentSeq: expectedPrevSeq },
        { $set: { ...matchStateAfter, currentSeq: nextSeq } },
        { new: true }
      );
      if (!casUpdated) {
        throw new Error(
          `Simulator write fenced for '${match.matchId}': expected seq=${expectedPrevSeq} was already superseded`
        );
      }
    } else {
      await match.save();
    }
  } catch (saveError) {
    retainPendingBallBroadcast(ball);
    let persistedMatch;
    try {
      persistedMatch = await Match.findOne({ matchId: match.matchId });
    } catch (verificationError) {
      console.error(JSON.stringify({
        event: 'simulator_match_write_verification_failure',
        matchId: match.matchId,
        seq: nextSeq,
        error: verificationError.message,
      }));
      throw saveError;
    }
    if (Number(persistedMatch?.currentSeq) !== nextSeq) throw saveError;
    console.warn(JSON.stringify({
      event: 'simulator_match_write_confirmed_after_error',
      matchId: match.matchId,
      seq: nextSeq,
      error: saveError.message,
    }));
  } finally {
    timing.matchUpdateDurationMs = scheduler.now() - matchUpdateStartedAt;
  }

  const payload = formatBallEvent(ball);
  const broadcastStartedAt = scheduler.now();
  emitPersistedBall(ball);
  timing.broadcastDurationMs = scheduler.now() - broadcastStartedAt;

  let inningsSummary = null;
  let commentaryText = ball.commentary || '';
  let commentarySource = 'template';

  if (options.deferEnrichment) {
    scheduleCommentary(ball, payload, options);
    schedulePostProcessing(match.matchId, options.shouldRun, options);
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
        const updated = await Ball.updateOne(
          { matchId: ball.matchId, seq: ball.seq },
          { $set: { postProcessingPending: false } }
        );
        const matchedCount = updated?.matchedCount ?? updated?.n;
        if (matchedCount === 0) {
          throw new Error(`Pending ball ${ball.matchId}:${ball.seq} disappeared during post-processing`);
        }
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
  const normalizedIntervalMs = normalizeSimulationInterval(normalizedId, intervalMs);
  haltedMatches.delete(normalizedId);
  const previous = timers.get(normalizedId);
  if (previous) {
    previous.intervalMs = normalizedIntervalMs;
    previous.options = options;
    if (previous.timer !== null) previous.scheduler.clearTimeout(previous.timer);
    previous.nextScheduledAtMonotonicMs = previous.scheduler.now() + normalizedIntervalMs;
    previous.scheduleNextTick();
    return;
  }

  const scheduler = resolveScheduler(options.scheduler);
  const now = scheduler.now();
  const state = {
    matchId: normalizedId,
    timer: null,
    leaseTimer: null,
    lease: null,
    runningTick: false,
    runningPromise: null,
    stopped: false,
    scheduler,
    options,
    intervalMs: normalizedIntervalMs,
    nextScheduledAtMonotonicMs: now + normalizedIntervalMs,
    lastPersistedAtMonotonicMs: null,
    lastMetricsLogAt: now,
    lastFailureLogAt: null,
    lastLeaseWarningAt: null,
    metrics: {
      skippedTicks: 0,
      failedTicks: 0,
      completedTicks: 0,
      timeBetweenPersistedBallsMs: null,
      lastRecordedInterBallMs: null,
    },
  };
  timers.set(normalizedId, state);
  const leaseProvider = () => state.options.leaseProvider || simulatorLeaseProvider;

  async function ensureLease() {
    const provider = leaseProvider();
    if (!provider) {
      schedulePostProcessing(normalizedId, state.options.shouldRun, state.options);
      return true;
    }
    if (state.lease && (await state.lease.renew())) return true;
    state.lease = await provider(normalizedId);
    if (!state.lease) {
      const warningAt = scheduler.now();
      if (
        state.lastLeaseWarningAt === null ||
        warningAt - state.lastLeaseWarningAt >= FAILURE_LOG_INTERVAL_MS
      ) {
        state.lastLeaseWarningAt = warningAt;
        console.warn(JSON.stringify({
          event: 'simulator_lease_unavailable',
          matchId: normalizedId,
          skippedTicks: state.metrics.skippedTicks,
        }));
      }
      return false;
    }
    const acquiredLease = state.lease;
    schedulePostProcessing(
      normalizedId,
      async () => state.lease === acquiredLease && (await acquiredLease.renew()),
      state.options
    );
    if (!state.leaseTimer) {
      state.leaseTimer = scheduler.setInterval(async () => {
        try {
          if (!state.lease || !(await state.lease.renew())) {
            state.lease = null;
          }
        } catch (err) {
          state.lease = null;
          console.error(JSON.stringify({
            event: 'simulator_lease_renewal_failure',
            matchId: normalizedId,
            error: err.message,
          }));
        }
      }, LEASE_RENEW_INTERVAL_MS);
    }
    return true;
  }

  async function runTick(timing) {
    state.runningTick = true;
    activeTickMatches.add(normalizedId);
    let outcome = 'completed';
    let error = null;
    try {
      if (!(await ensureLease())) {
        outcome = 'skipped';
        return;
      }
      const tickLease = state.lease;
      const shouldRun = async () => {
        if (state.stopped || haltedMatches.has(normalizedId)) return false;
        if (tickLease) return state.lease === tickLease && (await tickLease.renew());
        return state.options.shouldRun ? state.options.shouldRun() : true;
      };
      const result = await advanceMatchOnce(normalizedId, {
        ...state.options,
        isTick: true,
        deferEnrichment: true,
        scheduler,
        timing,
        onDisabled: state.options.onDisabled || (() => stopSimulatorLoop(normalizedId)),
        shouldRun,
      });
      if (result.aborted) outcome = 'skipped';
    } catch (err) {
      outcome = 'failed';
      error = err;
    } finally {
      state.runningTick = false;
      activeTickMatches.delete(normalizedId);
      recordTickMetrics(state, timing, outcome, error);
    }
  }

  function scheduleNextTick() {
    if (state.stopped || timers.get(normalizedId) !== state) return;
    const delayMs = Math.max(
      0,
      state.nextScheduledAtMonotonicMs - scheduler.now()
    );
    state.timer = scheduler.setTimeout(onScheduledTick, delayMs);
  }

  function onScheduledTick() {
    state.timer = null;
    if (state.stopped || timers.get(normalizedId) !== state) return;

    const scheduledAtMonotonicMs = state.nextScheduledAtMonotonicMs;
    const actualStartAtMonotonicMs = scheduler.now();
    let nextScheduledAtMonotonicMs = scheduledAtMonotonicMs + state.intervalMs;
    let missedDeadlines = 0;
    if (nextScheduledAtMonotonicMs <= actualStartAtMonotonicMs) {
      missedDeadlines =
        Math.floor(
          (actualStartAtMonotonicMs - nextScheduledAtMonotonicMs) / state.intervalMs
        ) + 1;
      nextScheduledAtMonotonicMs += missedDeadlines * state.intervalMs;
    }
    state.nextScheduledAtMonotonicMs = nextScheduledAtMonotonicMs;
    scheduleNextTick();

    const timing = {
      scheduledAtMonotonicMs,
      actualStartAtMonotonicMs,
      scheduledTickTime: new Date(
        Date.now() + scheduledAtMonotonicMs - actualStartAtMonotonicMs
      ).toISOString(),
      actualTickStartTime: new Date().toISOString(),
      missedDeadlines,
    };
    if (haltedMatches.has(normalizedId)) return;
    if (activeTickMatches.has(normalizedId)) {
      recordTickMetrics(state, timing, 'skipped');
      return;
    }
    const tickPromise = runTick(timing).finally(() => {
      if (state.runningPromise === tickPromise) {
        state.runningPromise = null;
      }
    });
    state.runningPromise = tickPromise;
  }

  state.scheduleNextTick = scheduleNextTick;
  scheduleNextTick();
}

export async function stopSimulatorLoop(matchId = 'demo', { drainMs = 5000 } = {}) {
  const normalizedId = String(matchId).toLowerCase();
  haltedMatches.add(normalizedId);
  const state = timers.get(normalizedId);
  if (state) {
    state.stopped = true;
    if (state.timer !== null) state.scheduler.clearTimeout(state.timer);
    if (state.leaseTimer) state.scheduler.clearInterval(state.leaseTimer);
    timers.delete(normalizedId);
    cancelQueuedBackgroundTasks(normalizedId);
    lastCommentaryScheduledSeq.delete(normalizedId);
    state.leaseTimer = null;

    if (state.runningPromise) {
      let drainTimer;
      await Promise.race([
        state.runningPromise.catch(() => {}),
        new Promise((resolve) => {
          drainTimer = state.scheduler.setTimeout(resolve, Math.max(0, drainMs));
        }),
      ]).finally(() => {
        if (drainTimer !== undefined) state.scheduler.clearTimeout(drainTimer);
      });
    }

    const lease = state.lease;
    state.lease = null;
    if (lease) {
      await lease.release().catch((err) => {
        console.error(JSON.stringify({
          event: 'simulator_lease_release_failure',
          matchId: normalizedId,
          error: err.message,
        }));
      });
    }
  }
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

export async function stopAllSimulators(options = {}) {
  await Promise.all([...timers.keys()].map((id) => stopSimulatorLoop(id, options)));
}
