import { Router } from 'express';
import { User } from '../models/User.js';
import { Match } from '../models/Match.js';
import { Poll } from '../models/Poll.js';
import { Prediction } from '../models/Prediction.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { getActiveProvider } from '../services/ai/index.js';

const router = Router();
router.use(requireAuth, requireAdmin);

async function logAdminAction(req, action, entity, entityId = '', details = '') {
  try {
    await ActivityLog.create({
      adminId: req.user._id,
      adminName: req.user.name,
      action,
      entity,
      entityId: String(entityId),
      details,
    });
  } catch {
    // non-fatal
  }
}

// GET /api/admin/overview — real platform stats
router.get('/overview', async (_req, res, next) => {
  try {
    const [
      userCount,
      totalMatches,
      liveMatches,
      upcomingMatches,
      completedMatches,
      activePolls,
      totalPredictions,
      recentLogs,
    ] = await Promise.all([
      User.countDocuments({}),
      Match.countDocuments({}),
      Match.countDocuments({ status: 'live' }),
      Match.countDocuments({ status: 'upcoming' }),
      Match.countDocuments({ status: 'completed' }),
      Poll.countDocuments({ closed: false }),
      Prediction.countDocuments({}),
      ActivityLog.find({}).sort({ createdAt: -1 }).limit(15).lean(),
    ]);

    return res.json({
      stats: {
        users: userCount,
        matches: totalMatches,
        liveMatches,
        upcomingMatches,
        completedMatches,
        activePolls,
        totalPredictions,
      },
      recentLogs: recentLogs.map((l) => ({
        id: String(l._id),
        adminName: l.adminName,
        action: l.action,
        entity: l.entity,
        entityId: l.entityId,
        details: l.details,
        createdAt: l.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/users — never exposes passwords or tokens
router.get('/users', async (_req, res, next) => {
  try {
    const users = await User.find({}).sort({ createdAt: -1 }).limit(100);
    return res.json({ users: users.map((u) => u.toSafeJSON()) });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/users/:id/role
router.patch('/users/:id/role', async (req, res, next) => {
  try {
    const role = String(req.body?.role || '').toLowerCase();
    if (!['fan', 'admin'].includes(role)) {
      return res.status(400).json({ error: 'Role must be fan or admin' });
    }
    const target = await User.findByIdAndUpdate(
      req.params.id,
      { role },
      { new: true }
    );
    if (!target) return res.status(404).json({ error: 'User not found' });
    await logAdminAction(req, 'update_role', 'User', target._id, `Set role=${role}`);
    return res.json({ user: target.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/chat — recent messages for moderation
router.get('/chat', async (_req, res, next) => {
  try {
    const docs = await ChatMessage.find({}).sort({ createdAt: -1 }).limit(50);
    return res.json({ messages: docs.map((d) => d.toPublicJSON()) });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/chat/:id — remove a chat message
router.delete('/chat/:id', async (req, res, next) => {
  try {
    const deleted = await ChatMessage.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Message not found' });
    await logAdminAction(req, 'delete_chat', 'ChatMessage', req.params.id, deleted.text.slice(0, 60));
    return res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/polls/:id/close — close poll manually
router.patch('/polls/:id/close', async (req, res, next) => {
  try {
    const poll = await Poll.findByIdAndUpdate(req.params.id, { closed: true }, { new: true });
    if (!poll) return res.status(404).json({ error: 'Poll not found' });
    await logAdminAction(req, 'close_poll', 'Poll', poll._id, poll.question);
    return res.json({ poll: poll.toPublicJSON() });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/ai-status — provider status (NEVER exposes keys)
router.get('/ai-status', (_req, res) => {
  const provider = getActiveProvider();
  res.json({
    provider: provider.name,
    configured: provider.isConfigured(),
  });
});

// GET /api/admin/logs
router.get('/logs', async (_req, res, next) => {
  try {
    const logs = await ActivityLog.find({}).sort({ createdAt: -1 }).limit(50).lean();
    return res.json({
      logs: logs.map((l) => ({
        id: String(l._id),
        adminName: l.adminName,
        action: l.action,
        entity: l.entity,
        entityId: l.entityId,
        details: l.details,
        createdAt: l.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
