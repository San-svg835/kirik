import { useEffect, useState } from 'react';
import { Calendar, Check, Globe, Plus, Search, Trophy, Users } from 'lucide-react';
import { api } from '../services/api.js';
import { TeamFlag } from './TeamFlag.jsx';

export function DiscoveryPanel({ user, onFollowingChange, onOpenCompletedMatch }) {
  const [tab, setTab] = useState('fixtures');
  const [format, setFormat] = useState('');
  const [status, setStatus] = useState('');
  const [teamQuery, setTeamQuery] = useState('');
  const [playerQuery, setPlayerQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('');

  const [matches, setMatches] = useState([]);
  const [tournaments, setTournaments] = useState([]);
  const [teams, setTeams] = useState([]);
  const [players, setPlayers] = useState([]);
  const [selectedTeam, setSelectedTeam] = useState(null);
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [compareResult, setCompareResult] = useState(null);

  useEffect(() => {
    api.directoryMatches({ ...(format ? { format } : {}), ...(status ? { status } : {}) })
      .then((res) => setMatches(res.matches || []))
      .catch(() => {});
  }, [format, status]);

  useEffect(() => {
    api.directoryTournaments().then((r) => setTournaments(r.tournaments || [])).catch(() => {});
  }, []);

  useEffect(() => {
    api.directoryTeams(teamQuery).then((r) => setTeams(r.teams || [])).catch(() => {});
  }, [teamQuery]);

  useEffect(() => {
    api.directoryPlayers({ ...(playerQuery ? { q: playerQuery } : {}), ...(roleFilter ? { role: roleFilter } : {}) })
      .then((r) => setPlayers(r.players || []))
      .catch(() => {});
  }, [playerQuery, roleFilter]);

  async function toggleFollow(targetType, item) {
    if (!user) return;
    const id = item.slug || item.id;
    const res = item.isFollowing
      ? await api.unfollow(targetType, id)
      : await api.follow(targetType, id);

    if (targetType === 'team') {
      setTeams((prev) =>
        prev.map((t) =>
          (t.slug || t.id) === id
            ? { ...t, isFollowing: res.following, followerCount: res.followerCount }
            : t
        )
      );
      if (selectedTeam && (selectedTeam.slug || selectedTeam.id) === id) {
        setSelectedTeam((prev) => ({
          ...prev,
          isFollowing: res.following,
          followerCount: res.followerCount,
        }));
      }
    } else {
      setPlayers((prev) =>
        prev.map((p) =>
          (p.slug || p.id) === id
            ? { ...p, isFollowing: res.following, followerCount: res.followerCount }
            : p
        )
      );
      if (selectedPlayer && (selectedPlayer.slug || selectedPlayer.id) === id) {
        setSelectedPlayer((prev) => ({
          ...prev,
          isFollowing: res.following,
          followerCount: res.followerCount,
        }));
      }
    }
    onFollowingChange?.();
  }

  async function openTeamProfile(id) {
    try {
      const res = await api.directoryTeam(id);
      setSelectedTeam(res.team || null);
      setSelectedPlayer(null);
    } catch {
      // ignore
    }
  }

  async function openPlayerProfile(id) {
    try {
      const res = await api.directoryPlayer(id);
      setSelectedPlayer(res.player || null);
      setSelectedTeam(null);
    } catch {
      // ignore
    }
  }

  async function runSampleCompare(type, a, b) {
    try {
      const res = await api.directoryCompare(type, a, b);
      setCompareResult(res);
    } catch {
      setCompareResult(null);
    }
  }

  return (
    <section className="kb-card p-5 sm:p-6" aria-label="Match centre and discovery">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe className="h-5 w-5 text-kb-primary" aria-hidden="true" />
          <h2 className="text-base font-bold text-kb-text sm:text-lg">Match Centre & Discovery</h2>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-2 border-b border-kb-border pb-3">
        {[
          { id: 'fixtures', label: 'Matches', icon: Calendar },
          { id: 'teams', label: 'Teams', icon: Users },
          { id: 'players', label: 'Players', icon: Users },
          { id: 'tournaments', label: 'Tournaments', icon: Trophy },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setSelectedTeam(null);
                setSelectedPlayer(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-kb-primary text-kb-primary-fg'
                  : 'border border-kb-border bg-kb-surface text-kb-muted hover:text-kb-text'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'fixtures' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <select aria-label="Filter by format" value={format} onChange={(e) => setFormat(e.target.value)} className="kb-input w-auto py-1.5 text-xs">
              <option value="">All Formats</option>
              <option value="T20">T20</option>
              <option value="ODI">ODI</option>
              <option value="Test">Test</option>
            </select>
            <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="kb-input w-auto py-1.5 text-xs">
              <option value="">All Statuses</option>
              <option value="upcoming">Upcoming</option>
              <option value="completed">Completed</option>
            </select>
          </div>
          <ul className="space-y-2 text-xs">
            {matches.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-kb-border bg-kb-surface px-3.5 py-2.5">
                <div>
                  <p className="font-semibold text-kb-text">{m.title}</p>
                  <p className="text-[11px] text-kb-muted">{m.format} · {m.competition} · {new Date(m.date).toLocaleString()}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-md border border-kb-border bg-kb-card px-2 py-0.5 text-[10px] font-semibold uppercase text-kb-primary">{m.status}</span>
                  {m.status === 'completed' && (
                    <button
                      type="button"
                      onClick={() => onOpenCompletedMatch?.(m)}
                      className="kb-btn-primary px-3 py-1.5 text-[11px]"
                    >
                      View Scorecard
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'teams' && (
        <div className="space-y-4">
          <div className="relative max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-kb-muted" />
            <input
              type="text"
              value={teamQuery}
              onChange={(e) => setTeamQuery(e.target.value)}
              placeholder="Search teams..."
              className="kb-input py-1.5 pl-9 text-xs"
            />
          </div>

          {selectedTeam && (
            <div className="rounded-xl border border-kb-primary/40 bg-kb-surface p-4 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <TeamFlag code={selectedTeam.shortName} name={selectedTeam.name} size="md" />
                  <div>
                    <h3 className="text-sm font-bold text-kb-text">{selectedTeam.name} ({selectedTeam.shortName})</h3>
                    <p className="text-kb-muted">{selectedTeam.followerCount} followers</p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => toggleFollow('team', selectedTeam)}
                    className={selectedTeam.isFollowing ? 'kb-btn-secondary py-1 text-xs' : 'kb-btn-primary py-1 text-xs'}
                  >
                    {selectedTeam.isFollowing ? 'Following' : 'Follow Team'}
                  </button>
                  <button type="button" onClick={() => setSelectedTeam(null)} className="kb-btn-secondary py-1 text-xs">Close</button>
                </div>
              </div>
              {selectedTeam.players?.length > 0 && (
                <p className="text-kb-muted">
                  <strong className="text-kb-text">Squad:</strong> {selectedTeam.players.map((p) => p.name).join(', ')}
                </p>
              )}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            {teams.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-3 rounded-xl border border-kb-border bg-kb-surface p-3.5 text-xs">
                <button type="button" onClick={() => openTeamProfile(t.slug || t.id)} className="flex items-center gap-2.5 text-left">
                  <TeamFlag code={t.shortName} name={t.name} size="md" />
                  <div>
                    <p className="font-bold text-kb-text hover:underline">{t.name}</p>
                    <p className="text-[11px] text-kb-muted">{t.shortName} · {t.followerCount || 0} followers</p>
                  </div>
                </button>
                {user && (
                  <button
                    type="button"
                    onClick={() => toggleFollow('team', t)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                      t.isFollowing
                        ? 'border border-kb-border bg-kb-card text-kb-text'
                        : 'bg-kb-primary text-kb-primary-fg'
                    }`}
                  >
                    {t.isFollowing ? <><Check className="h-3 w-3" /> Following</> : <><Plus className="h-3 w-3" /> Follow</>}
                  </button>
                )}
              </div>
            ))}
          </div>

          <button type="button" onClick={() => runSampleCompare('team', 'ind', 'aus')} className="kb-btn-secondary py-1.5 text-xs">
            Compare IND vs AUS (H2H)
          </button>
          {compareResult?.type === 'team' && (
            <div className="rounded-xl border border-kb-primary/40 bg-kb-secondary p-3 text-xs">
              <p className="font-semibold text-kb-text">{compareResult.a.name} vs {compareResult.b.name}</p>
              {compareResult.headToHead ? (
                <p className="mt-1 text-kb-text">
                  Matches: {compareResult.headToHead.matches} · {compareResult.a.name}: {compareResult.headToHead.aWins} · {compareResult.b.name}: {compareResult.headToHead.bWins}
                </p>
              ) : (
                <p className="mt-1 text-kb-muted">{compareResult.message || 'Insufficient data'}</p>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'players' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-kb-muted" />
              <input
                type="text"
                value={playerQuery}
                onChange={(e) => setPlayerQuery(e.target.value)}
                placeholder="Search players..."
                className="kb-input py-1.5 pl-9 text-xs"
              />
            </div>
            <select aria-label="Filter by role" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="kb-input w-auto py-1.5 text-xs">
              <option value="">All Roles</option>
              <option value="batter">Batter</option>
              <option value="bowler">Bowler</option>
              <option value="allrounder">Allrounder</option>
              <option value="wicketkeeper">Keeper</option>
            </select>
          </div>

          {selectedPlayer && (
            <div className="rounded-xl border border-kb-primary/40 bg-kb-surface p-4 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-kb-text">{selectedPlayer.name}</h3>
                  <p className="text-kb-muted uppercase">{selectedPlayer.role} · {selectedPlayer.teamId} · {selectedPlayer.followerCount} followers</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => toggleFollow('player', selectedPlayer)}
                    className={selectedPlayer.isFollowing ? 'kb-btn-secondary py-1 text-xs' : 'kb-btn-primary py-1 text-xs'}
                  >
                    {selectedPlayer.isFollowing ? 'Following' : 'Follow Player'}
                  </button>
                  <button type="button" onClick={() => setSelectedPlayer(null)} className="kb-btn-secondary py-1 text-xs">Close</button>
                </div>
              </div>
              <p className="text-kb-text">
                Matches: {selectedPlayer.stats?.matches} · Runs: {selectedPlayer.stats?.runs} · Avg: {selectedPlayer.stats?.average} · SR: {selectedPlayer.stats?.strikeRate} · Wickets: {selectedPlayer.stats?.wickets}
              </p>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            {players.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-kb-border bg-kb-surface p-3.5 text-xs">
                <button type="button" onClick={() => openPlayerProfile(p.slug || p.id)} className="text-left">
                  <p className="font-bold text-kb-text hover:underline">{p.name}</p>
                  <p className="text-[11px] uppercase font-semibold text-kb-primary">{p.role} · {p.teamId}</p>
                  <p className="text-[11px] text-kb-muted">{p.followerCount || 0} followers</p>
                </button>
                {user && (
                  <button
                    type="button"
                    onClick={() => toggleFollow('player', p)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                      p.isFollowing
                        ? 'border border-kb-border bg-kb-card text-kb-text'
                        : 'bg-kb-primary text-kb-primary-fg'
                    }`}
                  >
                    {p.isFollowing ? <><Check className="h-3 w-3" /> Following</> : <><Plus className="h-3 w-3" /> Follow</>}
                  </button>
                )}
              </div>
            ))}
          </div>

          <button type="button" onClick={() => runSampleCompare('batter', 'rohit-sharma', 'virat-kohli')} className="kb-btn-secondary py-1.5 text-xs">
            Compare Rohit vs Kohli
          </button>
          {compareResult && compareResult.type !== 'team' && (
            <div className="rounded-xl border border-kb-primary/40 bg-kb-secondary p-3 text-xs">
              <p className="font-semibold text-kb-text">{compareResult.a.name} vs {compareResult.b.name}</p>
              <p className="mt-1 text-kb-text">
                {compareResult.a.name}: {compareResult.a.stats?.runs} runs (Avg {compareResult.a.stats?.average}) · {compareResult.b.name}: {compareResult.b.stats?.runs} runs (Avg {compareResult.b.stats?.average})
              </p>
            </div>
          )}
        </div>
      )}

      {tab === 'tournaments' && tournaments[0] && (
        <div className="space-y-4">
          <p className="text-sm font-semibold text-kb-text">{tournaments[0].name}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-kb-border text-kb-muted">
                  <th className="py-1.5 pr-2">#</th>
                  <th className="py-1.5 px-2">Team</th>
                  <th className="py-1.5 px-2 text-right">P</th>
                  <th className="py-1.5 px-2 text-right">W</th>
                  <th className="py-1.5 px-2 text-right">L</th>
                  <th className="py-1.5 px-2 text-right">NRR</th>
                  <th className="py-1.5 pl-2 text-right">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-kb-border">
                {(tournaments[0].standings || []).map((row) => (
                  <tr key={row.teamSlug || row.teamId}>
                    <td className="py-2 pr-2 text-kb-muted">{row.rank}</td>
                    <td className="py-2 px-2 font-semibold text-kb-text">{row.teamName || row.team}</td>
                    <td className="py-2 px-2 text-right text-kb-muted">{row.played}</td>
                    <td className="py-2 px-2 text-right text-kb-muted">{row.won}</td>
                    <td className="py-2 px-2 text-right text-kb-muted">{row.lost}</td>
                    <td className="py-2 px-2 text-right text-kb-muted">{row.nrr}</td>
                    <td className="py-2 pl-2 text-right font-bold text-kb-primary">{row.pts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
