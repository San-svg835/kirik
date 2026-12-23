import { Router } from 'express';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import {
  advanceMatchOnce,
  startSimulatorLoop,
  stopSimulatorLoop,
} from '../services/simulator.js';
import { buildScorecardAndAnalytics } from '../services/scorecard.js';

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
      return res.status(404).json({ error: `Match '${matchId}' not found` });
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

// POST /api/matches/:id/simulate — Admin only
router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const action = String(req.body?.action || 'step').toLowerCase();

    if (action === 'start') {
      const match = await Match.findOne({ matchId });
      if (!match) return res.status(404).json({ error: `Match '${matchId}' not found` });
      match.simulatorEnabled = true;
      await match.save();
      const intervalMs = Number(process.env.SIMULATOR_INTERVAL_MS) || 2500;
      startSimulatorLoop(matchId, intervalMs);
      return res.json({ status: 'started', match: match.toPublicJSON() });
    }

    if (action === 'stop') {
      const match = await Match.findOne({ matchId });
      if (!match) return res.status(404).json({ error: `Match '${matchId}' not found` });
      match.simulatorEnabled = false;
      await match.save();
      stopSimulatorLoop(matchId);
      return res.json({ status: 'stopped', match: match.toPublicJSON() });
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
