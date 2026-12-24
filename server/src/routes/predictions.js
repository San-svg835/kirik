import { Router } from 'express';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { Prediction, VALID_BUCKETS } from '../models/Prediction.js';
import { requireAuth } from '../middleware/auth.js';
import { buildLeaderboard, isOverLocked } from '../services/predictionEngine.js';

const router = Router();

// POST /api/matches/:id/predictions — Body { innings, over, bucket }
router.post('/:id/predictions', requireAuth, async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucket = String(req.body?.bucket || '').trim();

    if (![1, 2].includes(innings)) {
      return res.status(400).json({ error: 'innings must be 1 or 2' });
    }
    if (!Number.isInteger(over) || over < 0) {
      return res.status(400).json({ error: 'over must be a non-negative integer' });
    }
    if (!VALID_BUCKETS.includes(bucket)) {
      return res.status(400).json({ error: 'bucket must be one of: 0-5, 6-10, 11+' });
    }

    const match = await Match.findOne({ matchId });
    if (!match) {
      return res.status(404).json({ error: `Match '${matchId}' not found` });
    }

    const existingBall = await Ball.findOne({
      matchId,
      cycleId: match.cycleId,
      innings,
      over,
    }).lean();

    const lockCheck = isOverLocked({
      match,
      targetInnings: innings,
      targetOver: over,
      hasBallInTargetOver: Boolean(existingBall),
    });

    if (lockCheck.locked) {
      return res.status(409).json({ error: lockCheck.reason || 'Prediction window is locked' });
    }

    const prediction = await Prediction.create({
      userId: req.user._id,
      userName: req.user.name,
      matchId,
      cycleId: match.cycleId,
      innings,
      over,
      bucket,
      status: 'pending',
    });

    return res.status(201).json({
      prediction: {
        id: prediction._id.toString(),
        matchId: prediction.matchId,
        cycleId: prediction.cycleId,
        innings: prediction.innings,
        over: prediction.over,
        bucket: prediction.bucket,
        status: prediction.status,
        actualRuns: prediction.actualRuns,
        points: prediction.points,
        createdAt: prediction.createdAt,
      },
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        error: 'You have already predicted this over for the current cycle and innings',
      });
    }
    next(err);
  }
});

// GET /api/matches/:id/predictions — authenticated fan's prediction history
router.get('/:id/predictions', requireAuth, async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const predictions = await Prediction.find({
      matchId,
      userId: req.user._id,
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    return res.json({
      predictions: predictions.map((p) => ({
        id: String(p._id),
        matchId: p.matchId,
        cycleId: p.cycleId,
        innings: p.innings,
        over: p.over,
        bucket: p.bucket,
        status: p.status,
        actualRuns: p.actualRuns,
        points: p.points,
        createdAt: p.createdAt,
        scoredAt: p.scoredAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/predictions/summary — aggregate actual fan estimates
router.get('/:id/predictions/summary', async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const match = await Match.findOne({ matchId });
    const cycleId = match?.cycleId;
    const filter = { matchId, ...(cycleId ? { cycleId } : {}) };
    const all = await Prediction.find(filter).lean();

    const midpointMap = { '0-5': 3, '6-10': 8, '11+': 13 };
    const counts = { '0-5': 0, '6-10': 0, '11+': 0 };
    let sum = 0;

    for (const p of all) {
      if (counts[p.bucket] !== undefined) counts[p.bucket] += 1;
      sum += midpointMap[p.bucket] || 0;
    }

    const participants = all.length;
    const averageEstimate = participants > 0 ? Number((sum / participants).toFixed(1)) : null;

    return res.json({
      summary: {
        matchId,
        participants,
        counts,
        averageEstimate,
        label: 'Fan-generated estimate from submitted predictions',
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/matches/:id/leaderboard — live rankings
router.get('/:id/leaderboard', async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const leaderboard = await buildLeaderboard(matchId);
    return res.json({ leaderboard });
  } catch (err) {
    next(err);
  }
});

export default router;
