import { Router } from 'express';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import {
  advanceMatchOnce,
  emitSimulatorStatus,
  startSimulatorLoop,
  stopSimulatorLoop,
} from '../services/simulator.js';
import { createInitialInningsScore } from '../services/scoring.js';
import { buildScorecardAndAnalytics } from '../services/scorecard.js';
import { SAMPLE_MATCHES } from '../services/sampleDirectory.js';
import { ActivityLog } from '../models/ActivityLog.js';

const router = Router();

// GET /api/matches — lists all matches including demo
router.get('/', async (_req, res, next) => {
  try {
    const matches = await Match.find({}).sort({ isDemo: -1, createdAt: -1 });
    return res.json({
      matches: matches.map((m) => m.toPublicJSON()),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id — single match details
router.get('/:id', async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const match = await Match.findOne({ matchId });
    if (!match) {
      return res.status(404).json({ error: `Match '${matchId}' not found` });
    }
    return res.json({ match: match.toPublicJSON() });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/balls?since=<seq> — every ball after seq, in order
router.get('/:id/balls', async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const rawSince = req.query.since;
    const since = rawSince !== undefined ? Number(rawSince) : 0;

    if (!Number.isFinite(since) || since < 0) {
      return res.status(400).json({ error: 'Query param "since" must be a non-negative integer' });
    }

    const balls = await Ball.find({
      matchId,
      seq: { $gt: Math.floor(since) },
    })
      .sort({ seq: 1 })
      .lean();

    return res.json({
      balls: balls.map((b) => ({
        type: 'ball',
        matchId: b.matchId,
        cycleId: b.cycleId,
        seq: b.seq,
        innings: b.innings,
        over: b.over,
        ballInOver: b.ballInOver,
        isLegal: b.isLegal,
        batter: b.batter,
        batterRuns: b.batterRuns,
        batterMilestones: b.batterMilestones || [],
        bowler: b.bowler,
        runs: b.runs,
        runsOffBat: b.runsOffBat,
        extras: b.extras,
        isWicket: b.isWicket,
        wicket: b.wicket,
        commentary: b.commentary || '',
        scoreboard: b.scoreboard,
        createdAt: b.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/scorecard — full batting/bowling scorecard and analytics
router.get('/:id/scorecard', async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const match = await Match.findOne({ matchId });
    if (!match) {
      const sample = SAMPLE_MATCHES.find((m) => String(m.id).toLowerCase() === matchId);
      if (!sample) {
        return res.status(404).json({ error: `Match '${matchId}' not found` });
      }
      const scorecard = buildScorecardAndAnalytics(
        {
          matchId: sample.id,
          title: sample.title,
          status: sample.status,
          phase: sample.status,
          statusText: sample.result || sample.status,
          competition: sample.competition,
          format: sample.format,
          venue: sample.venue || '',
          teamA: { shortName: sample.teamA?.toUpperCase(), name: sample.teamA?.toUpperCase() },
          teamB: { shortName: sample.teamB?.toUpperCase(), name: sample.teamB?.toUpperCase() },
          scores: [],
        },
        []
      );
      return res.json({ scorecard });
    }
    const requestedCycle =
      req.query.cycleId !== undefined ? Number(req.query.cycleId) : match.cycleId;
    const balls = await Ball.find({
      matchId,
      cycleId: Number.isFinite(requestedCycle) ? requestedCycle : match.cycleId,
    })
      .sort({ seq: 1 })
      .lean();

    const scorecard = buildScorecardAndAnalytics(
      match.toPublicJSON ? match.toPublicJSON() : match,
      balls
    );
    return res.json({ scorecard });
  } catch (err) {
    next(err);
  }
});

// POST /api/matches/:id/simulate — Admin only (start, pause, resume, stop, speed, switch_innings, end_innings, complete, restart, step)
router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const action = String(req.body?.action || 'step').toLowerCase();

    async function recordLog(details) {
      try {
        await ActivityLog.create({
          adminId: req.user._id,
          adminName: req.user.name,
          action: `sim_${action}`,
          entity: 'Match',
          entityId: matchId,
          details,
        });
      } catch {
        // ignore log errors in unit tests without DB
      }
    }

    if (action === 'start' || action === 'resume') {
      const match = await Match.findOne({ matchId });
      if (!match) return res.status(404).json({ error: `Match '${matchId}' not found` });
      match.simulatorEnabled = true;
      match.status = 'live';
      if (match.phase === 'completed') {
        match.cycleId += 1;
        match.innings = 1;
        match.phase = 'playing';
        match.target = null;
        match.scores = [createInitialInningsScore(1, match.teamA.shortName, match.teamB.shortName)];
      }
      await match.save();
      const intervalMs = Number(req.body?.speedMs) || match.simulationSpeedMs || Number(process.env.SIMULATOR_INTERVAL_MS) || 2500;
      startSimulatorLoop(matchId, intervalMs);
      emitSimulatorStatus(match, action);
      await recordLog(`Simulation ${action} (${intervalMs}ms)`);
      return res.json({ status: action === 'start' ? 'started' : 'resumed', match: match.toPublicJSON() });
    }

    if (action === 'pause' || action === 'stop') {
      const match = await Match.findOne({ matchId });
      if (!match) return res.status(404).json({ error: `Match '${matchId}' not found` });
      match.simulatorEnabled = false;
      await match.save();
      stopSimulatorLoop(matchId);
      emitSimulatorStatus(match, action);
      await recordLog(`Simulation ${action}`);
      return res.json({ status: action === 'pause' ? 'paused' : 'stopped', match: match.toPublicJSON() });
    }

    if (action === 'speed') {
      const match = await Match.findOne({ matchId });
      if (!match) return res.status(404).json({ error: `Match '${matchId}' not found` });
      const speedMs = Math.min(10000, Math.max(500, Number(req.body?.speedMs) || 2500));
      match.simulationSpeedMs = speedMs;
      await match.save();
      if (match.simulatorEnabled) {
        startSimulatorLoop(matchId, speedMs);
      }
      emitSimulatorStatus(match, 'speed');
      await recordLog(`Speed set to ${speedMs}ms`);
      return res.json({ status: 'speed_updated', match: match.toPublicJSON() });
    }

    if (action === 'switch_innings' || action === 'end_innings') {
      const match = await Match.findOne({ matchId });
      if (!match) return res.status(404).json({ error: `Match '${matchId}' not found` });
      if (match.innings === 1) {
        const inn1 = match.scores.find((s) => s.innings === 1);
        match.target = (inn1?.runs || 0) + 1;
        match.innings = 2;
        match.phase = 'playing';
        if (!match.scores.some((s) => s.innings === 2)) {
          match.scores.push(createInitialInningsScore(2, match.teamB.shortName, match.teamA.shortName));
        }
        match.statusText = `${match.teamB.name} need ${match.target} runs to win`;
      } else {
        match.phase = 'completed';
        match.status = 'completed';
        match.simulatorEnabled = false;
        stopSimulatorLoop(matchId);
      }
      await match.save();
      emitSimulatorStatus(match, action);
      await recordLog(`Admin triggered ${action}`);
      return res.json({ status: action, match: match.toPublicJSON() });
    }

    if (action === 'complete') {
      const match = await Match.findOne({ matchId });
      if (!match) return res.status(404).json({ error: `Match '${matchId}' not found` });
      match.phase = 'completed';
      match.status = 'completed';
      match.simulatorEnabled = false;
      stopSimulatorLoop(matchId);
      await match.save();
      emitSimulatorStatus(match, 'completed');
      await recordLog('Match marked completed');
      return res.json({ status: 'completed', match: match.toPublicJSON() });
    }

    if (action === 'restart') {
      const match = await Match.findOne({ matchId });
      if (!match) return res.status(404).json({ error: `Match '${matchId}' not found` });
      match.cycleId += 1;
      match.innings = 1;
      match.phase = 'playing';
      match.status = 'live';
      match.target = null;
      match.simulatorEnabled = true;
      match.scores = [createInitialInningsScore(1, match.teamA.shortName, match.teamB.shortName)];
      match.batterIndex = 0;
      match.nonStrikerIndex = 1;
      match.nextBatterIndex = 2;
      match.bowlerIndex = 0;
      match.statusText = `Cycle #${match.cycleId}: ${match.teamA.name} batting first`;
      await match.save();
      const intervalMs = match.simulationSpeedMs || Number(process.env.SIMULATOR_INTERVAL_MS) || 2500;
      startSimulatorLoop(matchId, intervalMs);
      emitSimulatorStatus(match, 'restarted');
      await recordLog(`Restarted match cycle #${match.cycleId}`);
      return res.json({ status: 'restarted', match: match.toPublicJSON() });
    }

    // Default: step forward by one ball immediately
    const result = await advanceMatchOnce(matchId);
    return res.json({
      status: 'stepped',
      ball: result.ball,
      match: result.match,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
