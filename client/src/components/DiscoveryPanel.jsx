import { useEffect, useState } from 'react';
import { Calendar, Globe, Trophy, Users } from 'lucide-react';
import { api } from '../services/api.js';

export function DiscoveryPanel() {
  const [tab, setTab] = useState('fixtures');
  const [format, setFormat] = useState('');
  const [status, setStatus] = useState('');
  const [matches, setMatches] = useState([]);
  const [tournaments, setTournaments] = useState([]);
  const [players, setPlayers] = useState([]);
  const [compareResult, setCompareResult] = useState(null);

  useEffect(() => {
    api.directoryMatches({ ...(format ? { format } : {}), ...(status ? { status } : {}) })
      .then((res) => setMatches(res.matches || []))
      .catch(() => {});
  }, [format, status]);

  useEffect(() => {
    api.directoryTournaments().then((r) => setTournaments(r.tournaments || [])).catch(() => {});
    api.directoryPlayers().then((r) => setPlayers(r.players || [])).catch(() => {});
  }, []);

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
          <h3 className="text-base font-bold text-kb-text sm:text-lg">Match Centre & Discovery</h3>
        </div>
        <span className="rounded-full border border-kb-border bg-kb-secondary px-2.5 py-0.5 text-[10px] font-semibold uppercase text-kb-text">
          Sample Data
        </span>
      </div>

      {/* Sliding tab pills matching wireframe */}
      <div className="mb-4 flex flex-wrap gap-2 border-b border-kb-border pb-3">
        {[
          { id: 'fixtures', label: 'Fixtures & Calendar', icon: Calendar },
          { id: 'tournaments', label: 'Tournament Centre', icon: Trophy },
          { id: 'teams', label: 'Teams & Players', icon: Users },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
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
            <select
              aria-label="Filter by format"
              value={format}
              onChange={(e) => setFormat(e.target.value)}
              className="kb-input w-auto py-1.5 text-xs"
            >
              <option value="">All Formats</option>
              <option value="T20">T20</option>
              <option value="ODI">ODI</option>
              <option value="Test">Test</option>
            </select>
            <select
              aria-label="Filter by status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="kb-input w-auto py-1.5 text-xs"
            >
              <option value="">All Statuses</option>
              <option value="upcoming">Upcoming</option>
              <option value="completed">Completed</option>
            </select>
          </div>
          {matches.length === 0 ? (
            <p className="text-xs text-kb-muted">No sample matches match these filters.</p>
          ) : (
            <ul className="space-y-2 text-xs">
              {matches.map((m) => (
                <li
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-kb-border bg-kb-surface px-3.5 py-2.5"
                >
                  <div>
                    <p className="font-semibold text-kb-text">{m.title}</p>
                    <p className="text-[11px] text-kb-muted">
                      {m.format} · {m.competition} · {new Date(m.date).toLocaleString()}
                    </p>
                  </div>
                  <span className="rounded-md border border-kb-border bg-kb-card px-2 py-0.5 text-[10px] font-semibold uppercase text-kb-primary">
                    {m.status}
                  </span>
                </li>
              ))}
            </ul>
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
                {tournaments[0].standings.map((row) => (
                  <tr key={row.teamId}>
                    <td className="py-2 pr-2 text-kb-muted">{row.rank}</td>
                    <td className="py-2 px-2 font-semibold text-kb-text">{row.team}</td>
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
          <div className="grid gap-3 md:grid-cols-2 text-xs">
            <div className="rounded-xl border border-kb-border bg-kb-surface p-3">
              <p className="mb-1.5 font-semibold text-kb-primary">Knockout Brackets</p>
              {tournaments[0].brackets.map((b) => (
                <p key={b.round} className="text-kb-text">
                  <strong>{b.round}:</strong> {b.match}
                </p>
              ))}
            </div>
            <div className="rounded-xl border border-kb-border bg-kb-surface p-3">
              <p className="mb-1.5 font-semibold text-kb-primary">Leading Players & Records</p>
              <p className="text-kb-text">Top Runs: {tournaments[0].leadingPlayers.topRuns.name} ({tournaments[0].leadingPlayers.topRuns.value})</p>
              <p className="text-kb-text">Top Wickets: {tournaments[0].leadingPlayers.topWickets.name} ({tournaments[0].leadingPlayers.topWickets.value})</p>
            </div>
          </div>
        </div>
      )}

      {tab === 'teams' && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {players.slice(0, 4).map((p) => (
              <div key={p.id} className="rounded-xl border border-kb-border bg-kb-surface p-3 text-xs">
                <p className="font-semibold text-kb-text">{p.name}</p>
                <p className="text-[11px] uppercase font-semibold text-kb-primary">{p.role} · {p.teamId}</p>
                <p className="mt-1 text-kb-muted">
                  M: {p.stats.matches} · Runs: {p.stats.runs} · Avg: {p.stats.average} · Wkts: {p.stats.wickets}
                </p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => runSampleCompare('team', 'ind', 'aus')}
              className="kb-btn-secondary py-1.5 text-xs"
            >
              Compare IND vs AUS (H2H)
            </button>
            <button
              type="button"
              onClick={() => runSampleCompare('batter', 'rohit-sharma', 'virat-kohli')}
              className="kb-btn-secondary py-1.5 text-xs"
            >
              Compare Rohit vs Kohli
            </button>
          </div>
          {compareResult && (
            <div className="rounded-xl border border-kb-primary/40 bg-kb-secondary p-3 text-xs">
              <p className="font-semibold text-kb-text">
                {compareResult.a.name} vs {compareResult.b.name} (Sample Data)
              </p>
              {compareResult.headToHead ? (
                <p className="mt-1 text-kb-text">
                  Matches: {compareResult.headToHead.matches} · {compareResult.a.name} wins: {compareResult.headToHead.aWins} · {compareResult.b.name} wins: {compareResult.headToHead.bWins} · NR: {compareResult.headToHead.noResult}
                </p>
              ) : (
                <p className="mt-1 text-kb-muted">{compareResult.message || 'Insufficient data'}</p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
