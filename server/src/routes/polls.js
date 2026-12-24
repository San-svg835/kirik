import { Router } from 'express';
import { Poll } from '../models/Poll.js';
import { PollVote } from '../models/PollVote.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { publishEvent } from '../services/eventBus.js';

const router = Router();

async function closeIfExpired(poll) {
  if (!poll.closed && new Date(poll.closesAt).getTime() <= Date.now()) {
    poll.closed = true;
    await poll.save();
    publishEvent(poll.toPublicJSON());
  }
  return poll;
}

// GET /api/matches/:id/polls — list match polls (auto-closing expired ones)
router.get('/:id/polls', async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const polls = await Poll.find({ matchId }).sort({ createdAt: -1 }).limit(20);

    const results = [];
    for (const poll of polls) {
      await closeIfExpired(poll);
      results.push(poll.toPublicJSON());
    }

    return res.json({ polls: results });
  } catch (err) {
    next(err);
  }
});

// POST /api/matches/:id/polls — admin creates a poll with durationHours (1, 3, 6, 12, 24)
router.post('/:id/polls', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const question = String(req.body?.question || '').trim();
    const rawOptions = Array.isArray(req.body?.options) ? req.body.options : [];
    const durationHours = req.body?.durationHours !== undefined ? Number(req.body.durationHours) : null;
    const durationMs =
      durationHours !== null && Number.isFinite(durationHours)
        ? Math.min(168, Math.max(1, durationHours)) * 3600 * 1000
        : Math.min(86400, Math.max(15, Number(req.body?.durationSeconds) || 3600)) * 1000;

    if (!question) {
      return res.status(400).json({ error: 'Poll question is required' });
    }
    const cleanOptions = rawOptions
      .map((label) => String(label || '').trim())
      .filter(Boolean);
    if (cleanOptions.length < 2 || cleanOptions.length > 6) {
      return res.status(400).json({ error: 'Provide between 2 and 6 poll options' });
    }

    const poll = await Poll.create({
      matchId,
      question,
      options: cleanOptions.map((label, idx) => ({
        id: `opt-${idx + 1}`,
        label,
        votes: 0,
      })),
      totalVotes: 0,
      closesAt: new Date(Date.now() + durationMs),
      closed: false,
      createdBy: req.user._id,
    });

    const payload = poll.toPublicJSON();
    publishEvent(payload);
    return res.status(201).json({ poll: payload });
  } catch (err) {
    next(err);
  }
});

// POST /api/matches/:id/polls/:pollId/vote — one vote per fan, no leaderboard points
router.post('/:id/polls/:pollId/vote', requireAuth, async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const pollId = req.params.pollId;
    const optionId = String(req.body?.optionId || '').trim();

    const poll = await Poll.findOne({ _id: pollId, matchId });
    if (!poll) {
      return res.status(404).json({ error: 'Poll not found' });
    }

    await closeIfExpired(poll);
    if (poll.closed) {
      return res.status(409).json({ error: 'This poll is closed' });
    }

    const option = poll.options.find((o) => o.id === optionId);
    if (!option) {
      return res.status(400).json({ error: 'Invalid poll option' });
    }

    try {
      await PollVote.create({
        pollId: poll._id,
        userId: req.user._id,
        optionId,
      });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ error: 'You have already voted in this poll' });
      }
      throw err;
    }

    option.votes = (option.votes || 0) + 1;
    poll.totalVotes = (poll.totalVotes || 0) + 1;
    if (typeof poll.markModified === 'function') poll.markModified('options');
    await poll.save();

    const payload = poll.toPublicJSON(optionId);
    publishEvent(payload);
    return res.status(201).json({ poll: payload });
  } catch (err) {
    next(err);
  }
});

export default router;
