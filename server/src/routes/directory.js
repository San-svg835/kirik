import mongoose from 'mongoose';
import { Router } from 'express';
import {
  SAMPLE_H2H,
  SAMPLE_MATCHES,
  SAMPLE_PLAYERS,
  SAMPLE_TEAMS,
  SAMPLE_TOURNAMENTS,
} from '../services/sampleDirectory.js';
import { Match } from '../models/Match.js';
import { Team } from '../models/Team.js';
import { Player } from '../models/Player.js';
import { Tournament } from '../models/Tournament.js';
import { Follow } from '../models/Follow.js';
import { requireAuth } from '../middleware/auth.js';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const router = Router();

function getOptionalUserId(req) {
  try {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ') || !env.jwtSecret) return null;
    const payload = jwt.verify(header.slice(7).trim(), env.jwtSecret);
    return payload?.sub || null;
  } catch {
    return null;
  }
}

function isDbConnected() {
  return mongoose.connection.readyState === 1;
}

// GET /api/directory/matches — discovery filters (includes DB matches + sample matches)
router.get('/matches', async (req, res, next) => {
  try {
    const { gender, format, level, competition, series, team, season, date, status } = req.query;

    let dbMatches = [];
    if (isDbConnected()) {
      const docs = await Match.find({}).sort({ createdAt: -1 }).lean();
      dbMatches = docs.map((m) => ({
        id: m.matchId,
        title: m.title,
        teamA: String(m.teamA?.shortName || '').toLowerCase(),
        teamB: String(m.teamB?.shortName || '').toLowerCase(),
        format: m.format || 'T20',
        gender: m.gender || 'men',
        level: m.level || 'international',
        competition: m.competition || 'Krikbuzz Series',
        series: m.competition || '',
        season: m.season || '2026',
        date: m.startTime ? new Date(m.startTime).toISOString() : new Date(m.createdAt || Date.now()).toISOString(),
        status: m.status || 'upcoming',
        venue: m.venue || '',
        statusText: m.statusText || '',
        isSampleData: Boolean(m.isSampleData),
      }));
    }

    const seen = new Set(dbMatches.map((m) => m.id));
    const combined = [...dbMatches, ...SAMPLE_MATCHES.filter((m) => !seen.has(m.id))];

    const filtered = combined.filter((m) => {
      if (gender && m.gender !== String(gender).toLowerCase()) return false;
      if (format && m.format.toLowerCase() !== String(format).toLowerCase()) return false;
      if (level && m.level !== String(level).toLowerCase()) return false;
      if (competition && !m.competition.toLowerCase().includes(String(competition).toLowerCase())) return false;
      if (series && m.series !== String(series)) return false;
      if (team) {
        const t = String(team).toLowerCase();
        if (m.teamA !== t && m.teamB !== t) return false;
      }
      if (season && m.season !== String(season)) return false;
      if (date && !m.date.startsWith(String(date))) return false;
      if (status && m.status !== String(status).toLowerCase()) return false;
      return true;
    });

    res.json({ matches: filtered, isSampleData: dbMatches.length === 0 });
  } catch (err) {
    next(err);
  }
});

router.get('/tournaments', async (_req, res, next) => {
  try {
    if (isDbConnected()) {
      const docs = await Tournament.find({}).sort({ createdAt: -1 });
      if (docs.length > 0) {
        return res.json({ tournaments: docs.map((d) => d.toPublicJSON()), isSampleData: false });
      }
    }
    res.json({ tournaments: SAMPLE_TOURNAMENTS, isSampleData: true });
  } catch (err) {
    next(err);
  }
});

router.get('/tournaments/:id', async (req, res, next) => {
  try {
    if (isDbConnected()) {
      const doc = await Tournament.findOne({ slug: String(req.params.id).toLowerCase() });
      if (doc) return res.json({ tournament: doc.toPublicJSON(), isSampleData: doc.isSampleData });
    }
    const t = SAMPLE_TOURNAMENTS.find((x) => x.id === req.params.id);
    if (!t) return res.status(404).json({ error: 'Tournament not found' });
    res.json({ tournament: t, isSampleData: true });
  } catch (err) {
    next(err);
  }
});

router.get('/teams', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const userId = getOptionalUserId(req);

    if (isDbConnected()) {
      const [docs, follows] = await Promise.all([
        Team.find({}).sort({ name: 1 }),
        userId ? Follow.find({ userId, targetType: 'team' }).lean() : Promise.resolve([]),
      ]);
      const followedSet = new Set(follows.map((f) => f.targetId));
      const filtered = q
        ? docs.filter((t) => t.name.toLowerCase().includes(q) || t.shortName.toLowerCase().includes(q))
        : docs;
      return res.json({
        teams: filtered.map((d) => d.toPublicJSON(followedSet.has(d.slug))),
      });
    }

    const filtered = q
      ? SAMPLE_TEAMS.filter((t) => t.name.toLowerCase().includes(q) || t.shortName.toLowerCase().includes(q))
      : SAMPLE_TEAMS;
    res.json({ teams: filtered, isSampleData: true });
  } catch (err) {
    next(err);
  }
});

router.get('/teams/:id', async (req, res, next) => {
  try {
    const slug = String(req.params.id).toLowerCase();
    const userId = getOptionalUserId(req);
    if (isDbConnected()) {
      const doc = await Team.findOne({ slug });
      if (doc) {
        const isFollowing = userId
          ? Boolean(await Follow.findOne({ userId, targetType: 'team', targetId: slug }).lean())
          : false;
        const squad = await Player.find({ teamSlug: slug }).sort({ name: 1 });
        return res.json({
          team: {
            ...doc.toPublicJSON(isFollowing),
            players: squad.map((p) => p.toPublicJSON()),
          },
        });
      }
    }
    const team = SAMPLE_TEAMS.find((x) => x.id === slug);
    if (!team) return res.status(404).json({ error: 'Team not found' });
    res.json({ team, isSampleData: true });
  } catch (err) {
    next(err);
  }
});

router.get('/players', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const role = String(req.query.role || '').trim().toLowerCase();
    const team = String(req.query.team || '').trim().toLowerCase();
    const userId = getOptionalUserId(req);

    if (isDbConnected()) {
      const [docs, follows] = await Promise.all([
        Player.find({}).sort({ name: 1 }),
        userId ? Follow.find({ userId, targetType: 'player' }).lean() : Promise.resolve([]),
      ]);
      const followedSet = new Set(follows.map((f) => f.targetId));
      const filtered = docs.filter((p) => {
        if (q && !p.name.toLowerCase().includes(q)) return false;
        if (role && p.role !== role) return false;
        if (team && p.teamSlug !== team) return false;
        return true;
      });
      return res.json({
        players: filtered.map((d) => d.toPublicJSON(followedSet.has(d.slug))),
      });
    }

    const filtered = SAMPLE_PLAYERS.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q)) return false;
      if (role && p.role !== role) return false;
      if (team && p.teamId !== team) return false;
      return true;
    });
    res.json({ players: filtered, isSampleData: true });
  } catch (err) {
    next(err);
  }
});

router.get('/players/:id', async (req, res, next) => {
  try {
    const slug = String(req.params.id).toLowerCase();
    const userId = getOptionalUserId(req);
    if (isDbConnected()) {
      const doc = await Player.findOne({ slug });
      if (doc) {
        const isFollowing = userId
          ? Boolean(await Follow.findOne({ userId, targetType: 'player', targetId: slug }).lean())
          : false;
        return res.json({ player: doc.toPublicJSON(isFollowing) });
      }
    }
    const player = SAMPLE_PLAYERS.find((x) => x.id === slug);
    if (!player) return res.status(404).json({ error: 'Player not found' });
    res.json({ player, isSampleData: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/directory/follow — Body { targetType: 'team'|'player', targetId }
router.post('/follow', requireAuth, async (req, res, next) => {
  try {
    const targetType = String(req.body?.targetType || '').toLowerCase();
    const targetId = String(req.body?.targetId || '').toLowerCase().trim();
    if (!['team', 'player'].includes(targetType) || !targetId) {
      return res.status(400).json({ error: 'targetType (team|player) and targetId are required' });
    }

    const Model = targetType === 'team' ? Team : Player;
    const target = await Model.findOne({ slug: targetId });
    if (!target) {
      return res.status(404).json({ error: `${targetType} '${targetId}' not found` });
    }

    try {
      await Follow.create({ userId: req.user._id, targetType, targetId });
      target.followerCount = (target.followerCount || 0) + 1;
      await target.save();
    } catch (err) {
      if (err.code !== 11000) throw err;
    }

    return res.status(201).json({
      following: true,
      targetType,
      targetId,
      followerCount: target.followerCount,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/directory/unfollow — Body { targetType: 'team'|'player', targetId }
router.post('/unfollow', requireAuth, async (req, res, next) => {
  try {
    const targetType = String(req.body?.targetType || '').toLowerCase();
    const targetId = String(req.body?.targetId || '').toLowerCase().trim();
    if (!['team', 'player'].includes(targetType) || !targetId) {
      return res.status(400).json({ error: 'targetType (team|player) and targetId are required' });
    }

    const Model = targetType === 'team' ? Team : Player;
    const target = await Model.findOne({ slug: targetId });
    if (!target) {
      return res.status(404).json({ error: `${targetType} '${targetId}' not found` });
    }

    const removed = await Follow.findOneAndDelete({
      userId: req.user._id,
      targetType,
      targetId,
    });
    if (removed) {
      target.followerCount = Math.max(0, (target.followerCount || 0) - 1);
      await target.save();
    }

    return res.json({
      following: false,
      targetType,
      targetId,
      followerCount: target.followerCount,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/directory/following — logged-in user's followed teams and players
router.get('/following', requireAuth, async (req, res, next) => {
  try {
    const follows = await Follow.find({ userId: req.user._id }).lean();
    const teamSlugs = follows.filter((f) => f.targetType === 'team').map((f) => f.targetId);
    const playerSlugs = follows.filter((f) => f.targetType === 'player').map((f) => f.targetId);

    const [teams, players] = await Promise.all([
      teamSlugs.length ? Team.find({ slug: { $in: teamSlugs } }) : Promise.resolve([]),
      playerSlugs.length ? Player.find({ slug: { $in: playerSlugs } }) : Promise.resolve([]),
    ]);

    return res.json({
      teams: teams.map((t) => t.toPublicJSON(true)),
      players: players.map((p) => p.toPublicJSON(true)),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/directory/compare?type=batter|bowler|batter-bowler|team&a=<id>&b=<id>
router.get('/compare', async (req, res, next) => {
  try {
    const type = String(req.query.type || 'batter').toLowerCase();
    const aId = String(req.query.a || '').toLowerCase();
    const bId = String(req.query.b || '').toLowerCase();

    if (type === 'team') {
      const teamA = isDbConnected()
        ? (await Team.findOne({ slug: aId }))?.toPublicJSON()
        : SAMPLE_TEAMS.find((t) => t.id === aId);
      const teamB = isDbConnected()
        ? (await Team.findOne({ slug: bId }))?.toPublicJSON()
        : SAMPLE_TEAMS.find((t) => t.id === bId);
      if (!teamA || !teamB) return res.status(404).json({ error: 'Team(s) not found' });
      const h2h =
        SAMPLE_H2H[`${aId}:${bId}`] ||
        (SAMPLE_H2H[`${bId}:${aId}`]
          ? {
              matches: SAMPLE_H2H[`${bId}:${aId}`].matches,
              aWins: SAMPLE_H2H[`${bId}:${aId}`].bWins,
              bWins: SAMPLE_H2H[`${bId}:${aId}`].aWins,
              noResult: SAMPLE_H2H[`${bId}:${aId}`].noResult,
              isSampleData: true,
            }
          : null);
      return res.json({
        type,
        a: teamA,
        b: teamB,
        headToHead: h2h,
        message: h2h ? null : 'Insufficient data',
      });
    }

    const pA = isDbConnected()
      ? (await Player.findOne({ slug: aId }))?.toPublicJSON()
      : SAMPLE_PLAYERS.find((p) => p.id === aId);
    const pB = isDbConnected()
      ? (await Player.findOne({ slug: bId }))?.toPublicJSON()
      : SAMPLE_PLAYERS.find((p) => p.id === bId);
    if (!pA || !pB) return res.status(404).json({ error: 'Player(s) not found' });
    return res.json({
      type,
      a: pA,
      b: pB,
      headToHead: null,
      message: 'Head-to-head matchup data: Insufficient data',
    });
  } catch (err) {
    next(err);
  }
});

export default router;
