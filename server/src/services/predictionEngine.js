import { Prediction, VALID_BUCKETS } from '../models/Prediction.js';
import { Ball } from '../models/Ball.js';

export function bucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function calculatePredictionPoints(predictedBucket, actualRuns) {
  const actualBucket = bucketForRuns(actualRuns);
  if (predictedBucket === actualBucket) return 10;

  const predIdx = VALID_BUCKETS.indexOf(predictedBucket);
  const actualIdx = VALID_BUCKETS.indexOf(actualBucket);
  if (predIdx === -1 || actualIdx === -1) return 0;

  return Math.abs(predIdx - actualIdx) === 1 ? 3 : 0;
}

export function isOverLocked({ match, targetInnings, targetOver, hasBallInTargetOver = false }) {
  const currentInnings = match.innings || 1;
  const oversLimit = match.oversLimit || 20;

  if (targetInnings < currentInnings) return { locked: true, reason: 'Innings has already finished' };
  if (targetOver < 0 || targetOver >= oversLimit) {
    return { locked: true, reason: `Over must be between 0 and ${oversLimit - 1}` };
  }
  if (match.phase === 'completed') {
    return { locked: true, reason: 'Match cycle has completed' };
  }
  if (targetInnings > currentInnings) {
    return { locked: false, reason: null };
  }

  // Same innings: lock if the over has already started or completed
  const activeScore = (match.scores || []).find((s) => s.innings === currentInnings);
  const legalBalls = activeScore?.legalBalls || 0;
  const currentOver = Math.floor(legalBalls / 6);
  const ballsIntoCurrentOver = legalBalls % 6;

  if (targetOver < currentOver) {
    return { locked: true, reason: `Over ${targetOver} has already completed` };
  }
  if (targetOver === currentOver && (ballsIntoCurrentOver > 0 || hasBallInTargetOver)) {
    return { locked: true, reason: `Over ${targetOver} has already started and is locked` };
  }

  return { locked: false, reason: null };
}

export function getNextOpenOver(match) {
  const currentInnings = match.innings || 1;
  const oversLimit = match.oversLimit || 20;
  const activeScore = (match.scores || []).find((s) => s.innings === currentInnings);
  const legalBalls = activeScore?.legalBalls || 0;
  const currentOver = Math.floor(legalBalls / 6);
  const ballsIntoCurrentOver = legalBalls % 6;

  const candidate = ballsIntoCurrentOver > 0 ? currentOver + 1 : currentOver;
  if (candidate >= oversLimit) {
    if (currentInnings === 1) return { innings: 2, over: 0 };
    return null;
  }
  return { innings: currentInnings, over: candidate };
}

export async function scoreCompletedOver({ matchId, cycleId, innings, over }) {
  const normalizedId = String(matchId).toLowerCase();
  const pending = await Prediction.find({
    matchId: normalizedId,
    cycleId,
    innings,
    over,
    status: 'pending',
  });

  if (!pending.length) return { scored: 0, actualRuns: 0, bucket: '0-5' };

  const ballsInOver = await Ball.find({
    matchId: normalizedId,
    cycleId,
    innings,
    over,
  }).lean();

  const actualRuns = ballsInOver.reduce((sum, b) => sum + Number(b.runs || 0), 0);
  const actualBucket = bucketForRuns(actualRuns);
  const now = new Date();

  for (const pred of pending) {
    pred.actualRuns = actualRuns;
    pred.points = calculatePredictionPoints(pred.bucket, actualRuns);
    pred.status = 'scored';
    pred.scoredAt = now;
    await pred.save();
  }

  return { scored: pending.length, actualRuns, bucket: actualBucket };
}

export async function buildLeaderboard(matchId) {
  const normalizedId = String(matchId).toLowerCase();
  const rows = await Prediction.aggregate([
    { $match: { matchId: normalizedId, status: 'scored' } },
    {
      $group: {
        _id: '$userId',
        userName: { $last: '$userName' },
        totalPoints: { $sum: '$points' },
        totalPredictions: { $sum: 1 },
        exactHits: {
          $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] },
        },
        adjacentHits: {
          $sum: { $cond: [{ $eq: ['$points', 3] }, 1, 0] },
        },
      },
    },
    { $sort: { totalPoints: -1, exactHits: -1, totalPredictions: 1 } },
    { $limit: 50 },
  ]);

  return rows.map((row, idx) => ({
    rank: idx + 1,
    userId: String(row._id),
    name: row.userName,
    points: row.totalPoints,
    predictions: row.totalPredictions,
    exactHits: row.exactHits,
    adjacentHits: row.adjacentHits,
  }));
}
