import { Router } from 'express';
import { User } from '../models/User.js';
import { Match } from '../models/Match.js';
import { Team } from '../models/Team.js';
import { Player } from '../models/Player.js';
import { Tournament } from '../models/Tournament.js';
import { Poll } from '../models/Poll.js';
import { Prediction } from '../models/Prediction.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { PlatformSetting } from '../models/PlatformSetting.js';
import { createInitialInningsScore } from '../services/scoring.js';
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

// GET /api/admin/overview — real DB counts
router.get('/overview', async (_req, res, next) => {
  try {
    const [
      userCount,
      totalMatches,
      liveMatches,
      upcomingMatches,
      completedMatches,
      totalTeams,
      totalPlayers,
      activePolls,
      totalPredictions,
      pendingPredictions,
      recentUsers,
      recentLogs,
    ] = await Promise.all([
      User.countDocuments({}),
      Match.countDocuments({}),
      Match.countDocuments({ status: 'live' }),
      Match.countDocuments({ status: 'upcoming' }),
      Match.countDocuments({ status: 'completed' }),
      Team.countDocuments({}),
      Player.countDocuments({}),
      Poll.countDocuments({ closed: false }),
      Prediction.countDocuments({}),
      Prediction.countDocuments({ status: 'pending' }),
      User.find({}).sort({ createdAt: -1 }).limit(5),
      ActivityLog.find({}).sort({ createdAt: -1 }).limit(15).lean(),
    ]);

    return res.json({
      stats: {
        users: userCount,
        matches: totalMatches,
        liveMatches,
        upcomingMatches,
        completedMatches,
        teams: totalTeams,
        players: totalPlayers,
        activePolls,
        totalPredictions,
        pendingPredictions,
      },
      recentUsers: recentUsers.map((u) => u.toSafeJSON()),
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

// MATCHES CRUD
router.post('/matches', async (req, res, next) => {
  try {
    const teamAName = String(req.body?.teamAName || '').trim();
    const teamAShort = String(req.body?.teamAShort || '').trim().toUpperCase();
    const teamBName = String(req.body?.teamBName || '').trim();
    const teamBShort = String(req.body?.teamBShort || '').trim().toUpperCase();
    const format = ['T20', 'ODI', 'Test'].includes(req.body?.format) ? req.body.format : 'T20';
    const oversLimit = Number(req.body?.oversLimit) || (format === 'ODI' ? 50 : 20);
    const venue = String(req.body?.venue || 'Krikbuzz Stadium').trim();
    const competition = String(req.body?.competition || 'Krikbuzz Series').trim();
    const status = ['upcoming', 'live', 'completed'].includes(req.body?.status) ? req.body.status : 'upcoming';

    if (!teamAName || !teamAShort || !teamBName || !teamBShort) {
      return res.status(400).json({ error: 'teamAName, teamAShort, teamBName, and teamBShort are required' });
    }

    const matchId = `${teamAShort.toLowerCase()}-${teamBShort.toLowerCase()}-${Date.now().toString().slice(-4)}`;
    const match = await Match.create({
      matchId,
      title: String(req.body?.title || `${teamAName} vs ${teamBName}`).trim(),
      teamA: { name: teamAName, shortName: teamAShort },
      teamB: { name: teamBName, shortName: teamBShort },
      format,
      oversLimit,
      venue,
      competition,
      status,
      isDemo: false,
      isSampleData: false,
      simulatorEnabled: false,
      scores: [createInitialInningsScore(1, teamAShort, teamBShort)],
      statusText: status === 'upcoming' ? 'Scheduled' : 'Match in progress',
    });

    await logAdminAction(req, 'create_match', 'Match', match.matchId, match.title);
    return res.status(201).json({ match: match.toPublicJSON() });
  } catch (err) {
    next(err);
  }
});

router.patch('/matches/:id', async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    const match = await Match.findOne({ matchId });
    if (!match) return res.status(404).json({ error: 'Match not found' });

    if (req.body?.title) match.title = String(req.body.title).trim();
    if (req.body?.venue) match.venue = String(req.body.venue).trim();
    if (req.body?.competition) match.competition = String(req.body.competition).trim();
    if (req.body?.statusText) match.statusText = String(req.body.statusText).trim();
    if (['upcoming', 'live', 'completed'].includes(req.body?.status)) {
      match.status = req.body.status;
    }
    await match.save();
    await logAdminAction(req, 'update_match', 'Match', matchId, `status=${match.status}`);
    return res.json({ match: match.toPublicJSON() });
  } catch (err) {
    next(err);
  }
});

router.delete('/matches/:id', async (req, res, next) => {
  try {
    const matchId = String(req.params.id).toLowerCase();
    if (matchId === 'demo') {
      return res.status(400).json({ error: 'The primary demo match cannot be deleted' });
    }
    const deleted = await Match.findOneAndDelete({ matchId });
    if (!deleted) return res.status(404).json({ error: 'Match not found' });
    await logAdminAction(req, 'delete_match', 'Match', matchId, deleted.title);
    return res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// TEAMS CRUD
router.get('/teams', async (_req, res, next) => {
  try {
    const docs = await Team.find({}).sort({ name: 1 });
    res.json({ teams: docs.map((d) => d.toPublicJSON()) });
  } catch (err) {
    next(err);
  }
});

router.post('/teams', async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const shortName = String(req.body?.shortName || '').trim().toUpperCase();
    if (!name || !shortName) return res.status(400).json({ error: 'Team name and shortName are required' });
    const slug = String(req.body?.slug || shortName).toLowerCase().replace(/[^a-z0-9-]/g, '-');
    const team = await Team.create({
      slug,
      name,
      shortName,
      logoUrl: String(req.body?.logoUrl || '').trim(),
      description: String(req.body?.description || '').trim(),
      gender: req.body?.gender === 'women' ? 'women' : 'men',
      level: ['international', 'league', 'domestic'].includes(req.body?.level) ? req.body.level : 'international',
    });
    await logAdminAction(req, 'create_team', 'Team', slug, name);
    res.status(201).json({ team: team.toPublicJSON() });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Team slug already exists' });
    next(err);
  }
});

router.patch('/teams/:id', async (req, res, next) => {
  try {
    const team = await Team.findOne({ slug: String(req.params.id).toLowerCase() });
    if (!team) return res.status(404).json({ error: 'Team not found' });
    if (req.body?.name) team.name = String(req.body.name).trim();
    if (req.body?.shortName) team.shortName = String(req.body.shortName).trim().toUpperCase();
    if (req.body?.description !== undefined) team.description = String(req.body.description).trim();
    if (req.body?.logoUrl !== undefined) team.logoUrl = String(req.body.logoUrl).trim();
    await team.save();
    await logAdminAction(req, 'update_team', 'Team', team.slug, team.name);
    res.json({ team: team.toPublicJSON() });
  } catch (err) {
    next(err);
  }
});

router.delete('/teams/:id', async (req, res, next) => {
  try {
    const deleted = await Team.findOneAndDelete({ slug: String(req.params.id).toLowerCase() });
    if (!deleted) return res.status(404).json({ error: 'Team not found' });
    await logAdminAction(req, 'delete_team', 'Team', deleted.slug, deleted.name);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// PLAYERS CRUD
router.get('/players', async (_req, res, next) => {
  try {
    const docs = await Player.find({}).sort({ name: 1 });
    res.json({ players: docs.map((d) => d.toPublicJSON()) });
  } catch (err) {
    next(err);
  }
});

router.post('/players', async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const teamSlug = String(req.body?.teamSlug || '').trim().toLowerCase();
    if (!name || !teamSlug) return res.status(400).json({ error: 'Player name and teamSlug are required' });
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const role = ['batter', 'bowler', 'allrounder', 'wicketkeeper'].includes(req.body?.role) ? req.body.role : 'batter';
    const player = await Player.create({
      slug,
      name,
      teamSlug,
      role,
      imageUrl: String(req.body?.imageUrl || '').trim(),
      stats: {
        matches: Number(req.body?.matches) || 0,
        runs: Number(req.body?.runs) || 0,
        average: Number(req.body?.average) || 0,
        strikeRate: Number(req.body?.strikeRate) || 0,
        wickets: Number(req.body?.wickets) || 0,
        economy: Number(req.body?.economy) || 0,
      },
    });
    await logAdminAction(req, 'create_player', 'Player', slug, name);
    res.status(201).json({ player: player.toPublicJSON() });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Player already exists' });
    next(err);
  }
});

router.patch('/players/:id', async (req, res, next) => {
  try {
    const player = await Player.findOne({ slug: String(req.params.id).toLowerCase() });
    if (!player) return res.status(404).json({ error: 'Player not found' });
    if (req.body?.name) player.name = String(req.body.name).trim();
    if (req.body?.teamSlug) player.teamSlug = String(req.body.teamSlug).trim().toLowerCase();
    if (['batter', 'bowler', 'allrounder', 'wicketkeeper'].includes(req.body?.role)) player.role = req.body.role;
    if (req.body?.imageUrl !== undefined) player.imageUrl = String(req.body.imageUrl).trim();
    await player.save();
    await logAdminAction(req, 'update_player', 'Player', player.slug, player.name);
    res.json({ player: player.toPublicJSON() });
  } catch (err) {
    next(err);
  }
});

router.delete('/players/:id', async (req, res, next) => {
  try {
    const deleted = await Player.findOneAndDelete({ slug: String(req.params.id).toLowerCase() });
    if (!deleted) return res.status(404).json({ error: 'Player not found' });
    await logAdminAction(req, 'delete_player', 'Player', deleted.slug, deleted.name);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// TOURNAMENTS CRUD
router.get('/tournaments', async (_req, res, next) => {
  try {
    const docs = await Tournament.find({}).sort({ createdAt: -1 });
    res.json({ tournaments: docs.map((d) => d.toPublicJSON()) });
  } catch (err) {
    next(err);
  }
});

router.post('/tournaments', async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Tournament name is required' });
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const tournament = await Tournament.create({
      slug,
      name,
      season: String(req.body?.season || '2026'),
      format: ['T20', 'ODI', 'Test'].includes(req.body?.format) ? req.body.format : 'T20',
      qualificationRules: String(req.body?.qualificationRules || 'Top 2 teams qualify.').trim(),
      status: ['upcoming', 'live', 'completed'].includes(req.body?.status) ? req.body.status : 'upcoming',
    });
    await logAdminAction(req, 'create_tournament', 'Tournament', slug, name);
    res.status(201).json({ tournament: tournament.toPublicJSON() });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Tournament already exists' });
    next(err);
  }
});

router.delete('/tournaments/:id', async (req, res, next) => {
  try {
    const deleted = await Tournament.findOneAndDelete({ slug: String(req.params.id).toLowerCase() });
    if (!deleted) return res.status(404).json({ error: 'Tournament not found' });
    await logAdminAction(req, 'delete_tournament', 'Tournament', deleted.slug, deleted.name);
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// USERS MANAGEMENT
router.get('/users', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const users = await User.find({}).sort({ createdAt: -1 }).limit(100);
    const filtered = q
      ? users.filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
      : users;
    return res.json({ users: filtered.map((u) => u.toSafeJSON()) });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:id/role', async (req, res, next) => {
  try {
    const role = String(req.body?.role || '').toLowerCase();
    if (!['fan', 'admin'].includes(role)) {
      return res.status(400).json({ error: 'Role must be fan or admin' });
    }
    const target = await User.findByIdAndUpdate(req.params.id, { role }, { new: true });
    if (!target) return res.status(404).json({ error: 'User not found' });
    await logAdminAction(req, 'update_role', 'User', target._id, `Set role=${role}`);
    return res.json({ user: target.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:id/status', async (req, res, next) => {
  try {
    const status = String(req.body?.status || '').toLowerCase();
    if (!['active', 'suspended'].includes(status)) {
      return res.status(400).json({ error: 'Status must be active or suspended' });
    }
    const target = await User.findByIdAndUpdate(req.params.id, { status }, { new: true });
    if (!target) return res.status(404).json({ error: 'User not found' });
    await logAdminAction(req, 'update_user_status', 'User', target._id, `Set status=${status}`);
    return res.json({ user: target.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

router.post('/users/:id/warn', async (req, res, next) => {
  try {
    const target = await User.findByIdAndUpdate(
      req.params.id,
      { $inc: { warnings: 1 } },
      { new: true }
    );
    if (!target) return res.status(404).json({ error: 'User not found' });
    await logAdminAction(req, 'warn_user', 'User', target._id, `Warnings=${target.warnings}`);
    return res.json({ user: target.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

// CHAT & POLLS MODERATION
router.get('/chat', async (_req, res, next) => {
  try {
    const docs = await ChatMessage.find({}).sort({ createdAt: -1 }).limit(50);
    return res.json({ messages: docs.map((d) => d.toPublicJSON()) });
  } catch (err) {
    next(err);
  }
});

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

router.delete('/polls/:id', async (req, res, next) => {
  try {
    const deleted = await Poll.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Poll not found' });
    await logAdminAction(req, 'delete_poll', 'Poll', req.params.id, deleted.question);
    return res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// REPORTS & ANALYTICS
router.get('/reports', async (_req, res, next) => {
  try {
    const [usersTotal, predsTotal, predsScored, pollsTotal, chatTotal] = await Promise.all([
      User.countDocuments({}),
      Prediction.countDocuments({}),
      Prediction.countDocuments({ status: 'scored' }),
      Poll.countDocuments({}),
      ChatMessage.countDocuments({}),
    ]);
    res.json({
      engagement: {
        usersTotal,
        predictionsSubmitted: predsTotal,
        predictionsScored: predsScored,
        pollsCreated: pollsTotal,
        chatMessages: chatTotal,
      },
    });
  } catch (err) {
    next(err);
  }
});

// SETTINGS
router.get('/settings', async (_req, res, next) => {
  try {
    let settings = await PlatformSetting.findOne({ key: 'global' });
    if (!settings) settings = await PlatformSetting.create({ key: 'global' });
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

router.patch('/settings', async (req, res, next) => {
  try {
    let settings = await PlatformSetting.findOne({ key: 'global' });
    if (!settings) settings = await PlatformSetting.create({ key: 'global' });

    if (req.body?.platformName) settings.platformName = String(req.body.platformName).trim();
    if (typeof req.body?.notificationsEnabled === 'boolean') {
      settings.notificationsEnabled = req.body.notificationsEnabled;
    }
    if (typeof req.body?.aiModerationEnabled === 'boolean') {
      settings.aiModerationEnabled = req.body.aiModerationEnabled;
    }
    if (req.body?.defaultSimulationSpeedMs !== undefined) {
      settings.defaultSimulationSpeedMs = Math.min(10000, Math.max(500, Number(req.body.defaultSimulationSpeedMs) || 2500));
    }
    if (Array.isArray(req.body?.blockedWords)) {
      settings.blockedWords = req.body.blockedWords.map((w) => String(w).trim().toLowerCase()).filter(Boolean);
    }
    await settings.save();
    await logAdminAction(req, 'update_settings', 'PlatformSetting', 'global', 'Updated platform settings');
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

// DLS Calculator (ICC Standard Edition equations: G50 = 245; requires legitimate resource % R1 & R2)
router.post('/dls', async (req, res) => {
  const firstInningsScore = Number(req.body?.firstInningsScore);
  const currentTeam2Score = Number(req.body?.currentTeam2Score || 0);
  const r1 = Number(req.body?.resourceTeam1Pct);
  const r2 = Number(req.body?.resourceTeam2Pct);
  const format = ['T20', 'ODI'].includes(req.body?.format) ? req.body.format : 'T20';
  const g50 = 245;

  if (!Number.isFinite(firstInningsScore) || firstInningsScore < 0) {
    return res.status(400).json({ error: 'Valid firstInningsScore is required' });
  }
  if (!Number.isFinite(r1) || r1 <= 0 || r1 > 100 || !Number.isFinite(r2) || r2 <= 0 || r2 > 100) {
    return res.status(400).json({
      error: 'Legitimate resource percentages R1 and R2 (between 0.1 and 100) from the ICC DLS table are required.',
    });
  }

  let parScore;
  let methodNote;
  if (r2 < r1) {
    parScore = Math.floor(firstInningsScore * (r2 / r1));
    methodNote = `R2 (${r2}%) < R1 (${r1}%): Par = floor(${firstInningsScore} × ${r2} / ${r1})`;
  } else if (r2 === r1) {
    parScore = Math.floor(firstInningsScore);
    methodNote = `R2 (${r2}%) = R1 (${r1}%): Par = ${firstInningsScore}`;
  } else {
    parScore = Math.floor(firstInningsScore + g50 * ((r2 - r1) / 100));
    methodNote = `R2 (${r2}%) > R1 (${r1}%): Par = floor(${firstInningsScore} + ${g50} × (${r2} - ${r1}) / 100)`;
  }

  const revisedTarget = parScore + 1;
  const requiredRuns = Math.max(0, revisedTarget - currentTeam2Score);

  return res.json({
    method: 'ICC Duckworth-Lewis Standard Edition (G50 = 245)',
    format,
    resourceTeam1Pct: r1,
    resourceTeam2Pct: r2,
    parScore,
    revisedTarget,
    requiredRuns,
    calculationDetails: methodNote,
    note: 'Read-only calculation. Actual match scores are not modified.',
  });
});

// AI STATUS (never exposes keys)
router.get('/ai-status', (_req, res) => {
  const provider = getActiveProvider();
  res.json({
    provider: provider.name,
    configured: provider.isConfigured(),
  });
});

// ACTIVITY LOGS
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
