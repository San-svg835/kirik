import { Router } from 'express';
import {
  SAMPLE_H2H,
  SAMPLE_MATCHES,
  SAMPLE_PLAYERS,
  SAMPLE_TEAMS,
  SAMPLE_TOURNAMENTS,
} from '../services/sampleDirectory.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const userFavourites = new Map();

// GET /api/directory/matches — discovery filters
router.get('/matches', (req, res) => {
  const { gender, format, level, competition, series, team, season, date, status } = req.query;
  const filtered = SAMPLE_MATCHES.filter((m) => {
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

  res.json({ matches: filtered, isSampleData: true });
});

router.get('/tournaments', (_req, res) => {
  res.json({ tournaments: SAMPLE_TOURNAMENTS, isSampleData: true });
});

router.get('/tournaments/:id', (req, res) => {
  const t = SAMPLE_TOURNAMENTS.find((x) => x.id === req.params.id);
  if (!t) return res.status(404).json({ error: 'Tournament not found' });
  res.json({ tournament: t, isSampleData: true });
});

router.get('/teams', (_req, res) => {
  res.json({ teams: SAMPLE_TEAMS, isSampleData: true });
});

router.get('/teams/:id', (req, res) => {
  const team = SAMPLE_TEAMS.find((x) => x.id === String(req.params.id).toLowerCase());
  if (!team) return res.status(404).json({ error: 'Team not found' });
  res.json({ team, isSampleData: true });
});

router.get('/players', (_req, res) => {
  res.json({ players: SAMPLE_PLAYERS, isSampleData: true });
});

router.get('/players/:id', (req, res) => {
  const player = SAMPLE_PLAYERS.find((x) => x.id === String(req.params.id).toLowerCase());
  if (!player) return res.status(404).json({ error: 'Player not found' });
  res.json({ player, isSampleData: true });
});

// GET /api/directory/compare?type=batter|bowler|batter-bowler|team&a=<id>&b=<id>
router.get('/compare', (req, res) => {
  const type = String(req.query.type || 'batter').toLowerCase();
  const aId = String(req.query.a || '').toLowerCase();
  const bId = String(req.query.b || '').toLowerCase();

  if (type === 'team') {
    const teamA = SAMPLE_TEAMS.find((t) => t.id === aId);
    const teamB = SAMPLE_TEAMS.find((t) => t.id === bId);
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
      isSampleData: true,
    });
  }

  const pA = SAMPLE_PLAYERS.find((p) => p.id === aId);
  const pB = SAMPLE_PLAYERS.find((p) => p.id === bId);
  if (!pA || !pB) return res.status(404).json({ error: 'Player(s) not found' });
  return res.json({
    type,
    a: pA,
    b: pB,
    headToHead: null,
    message: 'Head-to-head matchup data: Insufficient data',
    isSampleData: true,
  });
});

router.get('/favourites', requireAuth, (req, res) => {
  const userId = String(req.user._id);
  const favs = userFavourites.get(userId) || { teams: [], players: [] };
  res.json({ favourites: favs });
});

router.put('/favourites', requireAuth, (req, res) => {
  const userId = String(req.user._id);
  const teams = Array.isArray(req.body?.teams) ? req.body.teams.map(String) : [];
  const players = Array.isArray(req.body?.players) ? req.body.players.map(String) : [];
  const favs = { teams, players };
  userFavourites.set(userId, favs);
  res.json({ favourites: favs });
});

export default router;
