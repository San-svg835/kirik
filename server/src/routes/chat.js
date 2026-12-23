import { Router } from 'express';
import { ChatMessage } from '../models/ChatMessage.js';
import { requireAuth } from '../middleware/auth.js';
import { createUserRateLimiter } from '../middleware/rateLimit.js';
import { moderateMessage } from '../services/moderation.js';
import { publishEvent } from '../services/eventBus.js';

const router = Router();

const chatRateLimit = createUserRateLimiter({ maxRequests: 5, windowMs: 10000 });

// GET /api/matches/:id/chat — stored chat history
router.get('/:id/chat', async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));

    const docs = await ChatMessage.find({ matchId })
      .sort({ createdAt: -1 })
      .limit(limit);

    const messages = docs.reverse().map((doc) =>
      typeof doc.toPublicJSON === 'function'
        ? doc.toPublicJSON()
        : {
            type: 'chat',
            id: String(doc._id),
            matchId: doc.matchId,
            userId: String(doc.userId),
            userName: doc.userName,
            avatarUrl: doc.avatarUrl || '',
            text: doc.text,
            replyTo: doc.replyTo ? String(doc.replyTo) : null,
            reactions: doc.reactions || [],
            isPinned: Boolean(doc.isPinned),
            isAnnouncement: Boolean(doc.isAnnouncement),
            moderationMethod: doc.moderation?.method || 'filter',
            createdAt: doc.createdAt,
          }
    );

    return res.json({ messages });
  } catch (err) {
    next(err);
  }
});

// POST /api/matches/:id/chat — Body { text }
router.post('/:id/chat', requireAuth, chatRateLimit, async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const text = String(req.body?.text || '').trim();

    if (!text) {
      return res.status(400).json({ error: 'Message text is required' });
    }
    if (text.length > 500) {
      return res.status(400).json({ error: 'Message text must be 500 characters or fewer' });
    }

    // Moderate BEFORE saving or broadcasting
    const moderation = await moderateMessage(text);
    if (!moderation.allowed) {
      return res.status(422).json({
        error: moderation.reason || 'Message rejected by moderation',
        moderationMethod: moderation.method,
      });
    }

    const doc = await ChatMessage.create({
      matchId,
      userId: req.user._id,
      userName: req.user.name,
      avatarUrl: req.user.avatarUrl || '',
      text,
      moderation: {
        method: moderation.method,
        flagged: false,
      },
    });

    const payload = doc.toPublicJSON();
    publishEvent(payload);

    return res.status(201).json({ message: payload });
  } catch (err) {
    next(err);
  }
});

export default router;
