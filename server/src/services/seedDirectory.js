import { Team } from '../models/Team.js';
import { Player } from '../models/Player.js';
import { Tournament } from '../models/Tournament.js';
import { PlatformSetting } from '../models/PlatformSetting.js';
import { SAMPLE_PLAYERS, SAMPLE_TEAMS, SAMPLE_TOURNAMENTS } from './sampleDirectory.js';

export async function ensureDirectorySeeded() {
  const teamCount = await Team.countDocuments({});
  if (teamCount === 0) {
    await Team.insertMany(
      SAMPLE_TEAMS.map((t) => ({
        slug: t.id,
        name: t.name,
        shortName: t.shortName,
        gender: t.gender || 'men',
        level: t.level || 'international',
        description: `${t.name} national cricket squad`,
        stats: { matches: 30, wins: 19, losses: 10 },
        followerCount: 0,
        isSampleData: true,
      }))
    );
  }

  const playerCount = await Player.countDocuments({});
  if (playerCount === 0) {
    await Player.insertMany(
      SAMPLE_PLAYERS.map((p) => ({
        slug: p.id,
        name: p.name,
        teamSlug: p.teamId,
        role: p.role,
        stats: p.stats,
        followerCount: 0,
        isSampleData: true,
      }))
    );
  }

  const tournamentCount = await Tournament.countDocuments({});
  if (tournamentCount === 0) {
    await Tournament.insertMany(
      SAMPLE_TOURNAMENTS.map((tr) => ({
        slug: tr.id,
        name: tr.name,
        season: tr.season,
        format: tr.format,
        teams: tr.standings.map((s) => s.teamId),
        standings: tr.standings.map((s) => ({
          rank: s.rank,
          teamSlug: s.teamId,
          teamName: s.team,
          played: s.played,
          won: s.won,
          lost: s.lost,
          nrr: s.nrr,
          pts: s.pts,
        })),
        status: 'live',
        isSampleData: true,
      }))
    );
  }

  await PlatformSetting.findOneAndUpdate(
    { key: 'global' },
    { $setOnInsert: { key: 'global' } },
    { upsert: true }
  );
}
