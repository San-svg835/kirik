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
import { generateBallCommentary } from './commentary.js';
import { generateAndSaveInningsSummary } from './inningsSummary.js';

const DEFAULT_INTERVAL_MS = 2500;
const timers = new Map();
const listeners = new Set();
const haltedMatches = new Set();

export function isSimulatorRunning(matchId = 'demo') {
  return timers.has(String(matchId).toLowerCase());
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

    // On server restart, make sure currentSeq is at least the highest persisted ball seq
    const latestBall = await Ball.findOne({ matchId: preset.matchId }).sort({ seq: -1 }).lean();
    if (latestBall && latestBall.seq > match.currentSeq) {
      match.currentSeq = latestBall.seq;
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
  const randomFn = options.randomFn || Math.random;
  const normalizedId = String(matchId).toLowerCase();
  const match = await Match.findOne({ matchId: normalizedId });
  if (!match) {
    const err = new Error(`Match '${normalizedId}' not found`);
    err.status = 404;
    throw err;
  }

  // Handle innings break or completed match loop restarts automatically
  if (match.phase === 'innings_break') {
    match.innings = 2;
    match.phase = 'playing';
    match.batterIndex = 0;
    match.nonStrikerIndex = 1;
    match.nextBatterIndex = 2;
    match.bowlerIndex = 0;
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

  const ball = await Ball.create({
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
  });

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

  match.markModified('scores');
  await match.save();

  const payload = {
    type: 'ball',
    matchId: match.matchId,
    cycleId: ball.cycleId,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    isLegal: ball.isLegal,
    batter: ball.batter,
    batterRuns: ball.batterRuns,
    batterMilestones: ball.batterMilestones,
    bowler: ball.bowler,
    runs: ball.runs,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    isWicket: ball.isWicket,
    wicket: ball.wicket,
    commentary: ball.commentary,
    scoreboard: ball.scoreboard,
    statusText: match.statusText,
    currentPlayers: match.currentPlayers,
    phase: match.phase,
    target: match.target,
    oversLimit: match.oversLimit,
    simulatorEnabled: match.simulatorEnabled,
    createdAt: ball.createdAt,
  };

  if (options.isTick && haltedMatches.has(match.matchId)) {
    return { aborted: true, match: match.toPublicJSON() };
  }
  emitEvent(payload);

  // Generate one-line commentary strictly from this ball's data AFTER ball is broadcast
  let commentaryText = '';
  let commentarySource = 'template';
  try {
    const commentaryResult = await generateBallCommentary(payload, {
      aiFn: options.commentaryAiFn,
    });
    commentaryText = commentaryResult.commentary;
    commentarySource = commentaryResult.source;

    if (
      mongoose.connection.readyState === 1 ||
      Ball.updateOne !== mongoose.Model.updateOne
    ) {
      await Ball.updateOne(
        { matchId: match.matchId, seq: ball.seq },
        { $set: { commentary: commentaryText } }
      );
    } else if (typeof ball.save === 'function') {
      ball.commentary = commentaryText;
      await ball.save();
    } else {
      ball.commentary = commentaryText;
    }

    emitEvent({
      type: 'commentary',
      matchId: match.matchId,
      cycleId: ball.cycleId,
      seq: ball.seq,
      innings: ball.innings,
      over: ball.over,
      ballInOver: ball.ballInOver,
      commentary: commentaryText,
      source: commentarySource,
    });
  } catch (err) {
    console.error('[commentary generation error]', err.message);
  }

  // Score predictions automatically when an over completes or an innings ends mid-over
  if (overCompleted || endCheck.ended) {
    try {
      const scoredResult = await scoreCompletedOver({
        matchId: match.matchId,
        cycleId: ball.cycleId,
        innings: ball.innings,
        over: ball.over,
      });
      if (scoredResult.scored > 0) {
        emitEvent({
          type: 'leaderboard_update',
          matchId: match.matchId,
          innings: ball.innings,
          over: ball.over,
          actualRuns: scoredResult.actualRuns,
          bucket: scoredResult.bucket,
          scoredCount: scoredResult.scored,
        });
      }
    } catch (err) {
      console.error('[prediction scoring error]', err.message);
    }
  }

  // Generate 3-highlight innings summary (G2) when an innings ends
  let inningsSummary = null;
  if (endCheck.ended) {
    try {
      inningsSummary = await generateAndSaveInningsSummary(match, ball.innings, {
        aiFn: options.summaryAiFn,
      });
      emitEvent(inningsSummary);
    } catch (err) {
      console.error('[innings summary error]', err.message);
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

export function startSimulatorLoop(matchId = 'demo', intervalMs = DEFAULT_INTERVAL_MS) {
  const normalizedId = String(matchId).toLowerCase();
  haltedMatches.delete(normalizedId);
  if (timers.has(normalizedId)) {
    clearInterval(timers.get(normalizedId));
    timers.delete(normalizedId);
  }

  let runningTick = false;
  const timer = setInterval(async () => {
    if (runningTick || haltedMatches.has(normalizedId)) return;
    runningTick = true;
    try {
      await advanceMatchOnce(normalizedId, { isTick: true });
    } catch (err) {
      console.error(`[simulator ${normalizedId}] tick failed:`, err.message);
    } finally {
      runningTick = false;
    }
  }, Math.max(500, Number(intervalMs) || DEFAULT_INTERVAL_MS));

  timers.set(normalizedId, timer);
}

export function stopSimulatorLoop(matchId = 'demo') {
  const normalizedId = String(matchId).toLowerCase();
  haltedMatches.add(normalizedId);
  const timer = timers.get(normalizedId);
  if (timer) {
    clearInterval(timer);
    timers.delete(normalizedId);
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

export function stopAllSimulators() {
  for (const id of timers.keys()) {
    stopSimulatorLoop(id);
  }
}
