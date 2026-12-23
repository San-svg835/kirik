import { Router } from 'express';
import { ChatMessage } from '../models/ChatMessage.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { createUserRateLimiter } from '../middleware/rateLimit.js';
import { moderateMessage } from '../services/moderation.js';
import { publishEvent } from '../services/eventBus.js';

const router = Router();

const chatRateLimit = createUserRateLimiter({ maxRequests: 5, windowMs: 10000 });
const ALLOWED_EMOJIS = ['👏', '🔥', '🏏', '😮', '❤️', '😂'];

function serializeChat(doc) {
  return typeof doc.toPublicJSON === 'function'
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
      };
}

// GET /api/matches/:id/chat — stored chat history
router.get('/:id/chat', async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));

    const docs = await ChatMessage.find({ matchId })
      .sort({ createdAt: -1 })
      .limit(limit);

    const messages = docs.reverse().map(serializeChat);
    return res.json({ messages });
  } catch (err) {
    next(err);
  }
});

// POST /api/matches/:id/chat — Body { text, replyTo?, isAnnouncement? }
router.post('/:id/chat', requireAuth, chatRateLimit, async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const text = String(req.body?.text || '').trim();
    const replyTo = req.body?.replyTo ? String(req.body.replyTo).trim() : null;
    const isAdmin = req.user.role === 'admin';
    const isAnnouncement = Boolean(req.body?.isAnnouncement && isAdmin);
    const isPinned = Boolean(req.body?.isPinned && isAdmin) || isAnnouncement;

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
      replyTo: replyTo || null,
      isPinned,
      isAnnouncement,
      moderation: {
        method: moderation.method,
        flagged: false,
      },
    });

    const payload = serializeChat(doc);
    publishEvent(payload);

    return res.status(201).json({ message: payload });
  } catch (err) {
    next(err);
  }
});

// POST /api/matches/:id/chat/:msgId/react — toggle emoji reaction on a message
router.post('/:id/chat/:msgId/react', requireAuth, async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const msgId = req.params.msgId;
    const emoji = String(req.body?.emoji || '').trim();

    if (!ALLOWED_EMOJIS.includes(emoji)) {
      return res.status(400).json({ error: `Emoji must be one of: ${ALLOWED_EMOJIS.join(' ')}` });
    }

    const doc = await ChatMessage.findOne({ _id: msgId, matchId });
    if (!doc) {
      return res.status(404).json({ error: 'Message not found' });
    }

    const userIdStr = String(req.user._id);
    if (!Array.isArray(doc.reactions)) doc.reactions = [];
    let entry = doc.reactions.find((r) => r.emoji === emoji);
    if (!entry) {
      entry = { emoji, userIds: [userIdStr] };
      doc.reactions.push(entry);
    } else {
      const idx = entry.userIds.indexOf(userIdStr);
      if (idx >= 0) {
        entry.userIds.splice(idx, 1);
      } else {
        entry.userIds.push(userIdStr);
      }
      if (entry.userIds.length === 0) {
        doc.reactions = doc.reactions.filter((r) => r.emoji !== emoji);
      }
    }

    if (typeof doc.markModified === 'function') doc.markModified('reactions');
    await doc.save();

    const payload = serializeChat(doc);
    publishEvent({ ...payload, type: 'chat_update' });
    return res.json({ message: payload });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/matches/:id/chat/:msgId/pin — admin pins/unpins announcement
router.patch('/:id/chat/:msgId/pin', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const msgId = req.params.msgId;
    const doc = await ChatMessage.findOne({ _id: msgId, matchId });
    if (!doc) {
      return res.status(404).json({ error: 'Message not found' });
    }

    const nextPinned =
      typeof req.body?.isPinned === 'boolean' ? req.body.isPinned : !doc.isPinned;
    doc.isPinned = nextPinned;
    if (nextPinned) doc.isAnnouncement = true;
    await doc.save();

    const payload = serializeChat(doc);
    publishEvent({ ...payload, type: 'chat_update' });
    return res.json({ message: payload });
  } catch (err) {
    next(err);
  }
});

export default router;
