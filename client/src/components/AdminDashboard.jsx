import { useEffect, useState } from 'react';
import {
  Activity,
  BarChart2,
  Bot,
  Calendar,
  FileText,
  LogOut,
  MessageSquare,
  Play,
  Settings,
  Shield,
  Trash2,
  Trophy,
  Users,
  Vote,
} from 'lucide-react';
import { api } from '../services/api.js';
import { PollsPanel } from './PollsPanel.jsx';
import { KrikbuzzLogo } from './KrikbuzzLogo.jsx';

const ADMIN_NAV = [
  { id: 'overview', label: 'Dashboard', icon: Activity },
  { id: 'matches', label: 'Matches', icon: Calendar },
  { id: 'sim', label: 'Live Match Control', icon: Play },
  { id: 'teams_players', label: 'Teams & Players', icon: Users },
  { id: 'tournaments', label: 'Tournaments', icon: Trophy },
  { id: 'users', label: 'User Management', icon: Shield },
  { id: 'polls', label: 'Poll Management', icon: Vote },
  { id: 'chat', label: 'Chat Moderation', icon: MessageSquare },
  { id: 'ai', label: 'AI & Content', icon: Bot },
  { id: 'reports', label: 'Reports & Analytics', icon: BarChart2 },
  { id: 'logs', label: 'Activity Logs', icon: FileText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function AdminDashboard({
  demoMatch,
  polls,
  user,
  onSimulate,
  simulating,
  onCreatePoll,
  onVotePoll,
  onLogout,
}) {
  const [tab, setTab] = useState('overview');
  const [overview, setOverview] = useState(null);
  const [matchesList, setMatchesList] = useState([]);
  const [teamsList, setTeamsList] = useState([]);
  const [playersList, setPlayersList] = useState([]);
  const [tournamentsList, setTournamentsList] = useState([]);
  const [usersList, setUsersList] = useState([]);
  const [userSearch, setUserSearch] = useState('');
  const [chatList, setChatList] = useState([]);
  const [aiStatus, setAiStatus] = useState(null);
  const [reports, setReports] = useState(null);
  const [logs, setLogs] = useState([]);
  const [settings, setSettings] = useState(null);
  const [speedMs, setSpeedMs] = useState(demoMatch?.simulationSpeedMs || 2500);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Quick create states
  const [newMatch, setNewMatch] = useState({ teamAName: '', teamAShort: '', teamBName: '', teamBShort: '', format: 'T20', venue: '' });
  const [newTeam, setNewTeam] = useState({ name: '', shortName: '', description: '' });
  const [newPlayer, setNewPlayer] = useState({ name: '', teamSlug: 'ind', role: 'batter' });
  const [newTournament, setNewTournament] = useState({ name: '', season: '2026', format: 'T20' });
  const [blockedWordsText, setBlockedWordsText] = useState('');

  async function refreshTab(target = tab) {
    setError('');
    try {
      if (target === 'overview') {
        setOverview(await api.adminOverview());
      } else if (target === 'matches') {
        const res = await api.matches();
        setMatchesList(res.matches || []);
      } else if (target === 'teams_players') {
        const [tRes, pRes] = await Promise.all([api.adminTeams(), api.adminPlayers()]);
        setTeamsList(tRes.teams || []);
        setPlayersList(pRes.players || []);
      } else if (target === 'tournaments') {
        const res = await api.adminTournaments();
        setTournamentsList(res.tournaments || []);
      } else if (target === 'users') {
        const res = await api.adminUsers(userSearch);
        setUsersList(res.users || []);
      } else if (target === 'chat') {
        const res = await api.adminChat();
        setChatList(res.messages || []);
      } else if (target === 'ai') {
        setAiStatus(await api.adminAiStatus());
      } else if (target === 'reports') {
        setReports(await api.adminReports());
      } else if (target === 'logs') {
        const res = await api.adminLogs();
        setLogs(res.logs || []);
      } else if (target === 'settings') {
        const res = await api.adminSettings();
        setSettings(res.settings || null);
        setBlockedWordsText((res.settings?.blockedWords || []).join(', '));
      }
    } catch (err) {
      setError(err.message || 'Admin request failed');
    }
  }

  useEffect(() => {
    refreshTab(tab);
  }, [tab]);

  function flash(msg) {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3500);
  }

  async function handleCreateMatch(e) {
    e.preventDefault();
    try {
      await api.adminCreateMatch(newMatch);
      setNewMatch({ teamAName: '', teamAShort: '', teamBName: '', teamBShort: '', format: 'T20', venue: '' });
      flash('Match created');
      refreshTab('matches');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteMatch(id) {
    if (!window.confirm(`Delete match "${id}"?`)) return;
    try {
      await api.adminDeleteMatch(id);
      flash('Match deleted');
      refreshTab('matches');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleCreateTeam(e) {
    e.preventDefault();
    try {
      await api.adminCreateTeam(newTeam);
      setNewTeam({ name: '', shortName: '', description: '' });
      flash('Team added');
      refreshTab('teams_players');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteTeam(slug) {
    if (!window.confirm(`Delete team "${slug}"?`)) return;
    try {
      await api.adminDeleteTeam(slug);
      refreshTab('teams_players');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleCreatePlayer(e) {
    e.preventDefault();
    try {
      await api.adminCreatePlayer(newPlayer);
      setNewPlayer({ name: '', teamSlug: 'ind', role: 'batter' });
      flash('Player added');
      refreshTab('teams_players');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeletePlayer(slug) {
    if (!window.confirm(`Delete player "${slug}"?`)) return;
    try {
      await api.adminDeletePlayer(slug);
      refreshTab('teams_players');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleCreateTournament(e) {
    e.preventDefault();
    try {
      await api.adminCreateTournament(newTournament);
      setNewTournament({ name: '', season: '2026', format: 'T20' });
      flash('Tournament created');
      refreshTab('tournaments');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    try {
      const blockedWords = blockedWordsText.split(',').map((s) => s.trim()).filter(Boolean);
      const res = await api.adminUpdateSettings({
        platformName: settings?.platformName || 'Krikbuzz Live',
        notificationsEnabled: Boolean(settings?.notificationsEnabled),
        aiModerationEnabled: Boolean(settings?.aiModerationEnabled),
        defaultSimulationSpeedMs: Number(settings?.defaultSimulationSpeedMs) || 2500,
        blockedWords,
      });
      setSettings(res.settings);
      flash('Platform settings saved');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Admin Left Sidebar */}
      <aside className="kb-card h-fit p-4 lg:col-span-3">
        <div className="mb-4 border-b border-kb-border pb-3">
          <KrikbuzzLogo compact />
          <p className="mt-1.5 text-[11px] font-bold uppercase tracking-wider text-kb-accent">
            Admin Console · {user?.name}
          </p>
        </div>
        <nav className="space-y-1" aria-label="Admin navigation">
          {ADMIN_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  tab === item.id
                    ? 'bg-kb-primary text-kb-primary-fg'
                    : 'text-kb-muted hover:bg-kb-surface hover:text-kb-text'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="mt-2 flex w-full items-center gap-2.5 rounded-xl border border-kb-border px-3 py-2 text-xs font-semibold text-kb-danger hover:bg-kb-surface"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Logout</span>
            </button>
          )}
        </nav>
      </aside>

      {/* Admin Main Content */}
      <div className="space-y-5 lg:col-span-9">
        {error && (
          <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-kb-danger">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="rounded-xl border border-kb-primary/40 bg-kb-secondary px-4 py-3 text-xs font-semibold text-kb-text">
            {notice}
          </div>
        )}

        {/* OVERVIEW */}
        {tab === 'overview' && (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { label: 'Registered Users', val: overview?.stats?.users ?? 0 },
                { label: 'Total Matches', val: overview?.stats?.matches ?? 0 },
                { label: 'Live / Upcoming / Done', val: `${overview?.stats?.liveMatches ?? 0} / ${overview?.stats?.upcomingMatches ?? 0} / ${overview?.stats?.completedMatches ?? 0}` },
                { label: 'Teams & Players', val: `${overview?.stats?.teams ?? 0} / ${overview?.stats?.players ?? 0}` },
                { label: 'Total Predictions', val: overview?.stats?.totalPredictions ?? 0 },
                { label: 'Pending Predictions', val: overview?.stats?.pendingPredictions ?? 0 },
                { label: 'Active Polls', val: overview?.stats?.activePolls ?? 0 },
              ].map((s) => (
                <div key={s.label} className="kb-card p-4">
                  <p className="text-[11px] text-kb-muted">{s.label}</p>
                  <p className="mt-1 text-xl font-extrabold text-kb-text">{s.val}</p>
                </div>
              ))}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="kb-card p-4 text-xs">
                <h2 className="mb-2 font-bold text-kb-text">Recent User Registrations</h2>
                <ul className="space-y-1.5">
                  {(overview?.recentUsers || []).map((u) => (
                    <li key={u.id} className="flex justify-between rounded-lg bg-kb-surface px-3 py-1.5">
                      <span className="font-semibold text-kb-text">{u.name}</span>
                      <span className="text-kb-muted">{u.email}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="kb-card p-4 text-xs">
                <h2 className="mb-2 font-bold text-kb-text">Recent Admin Activity</h2>
                <ul className="space-y-1.5">
                  {(overview?.recentLogs || []).slice(0, 5).map((l) => (
                    <li key={l.id} className="rounded-lg bg-kb-surface px-3 py-1.5">
                      <strong>{l.adminName}</strong> · {l.action} ({l.entity})
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* MATCHES CRUD */}
        {tab === 'matches' && (
          <div className="space-y-5">
            <form onSubmit={handleCreateMatch} className="kb-card p-5 space-y-3">
              <h2 className="text-sm font-bold text-kb-text">Create Match</h2>
              <div className="grid gap-2 sm:grid-cols-2">
                <input required placeholder="Team A Name (e.g. India)" value={newMatch.teamAName} onChange={(e) => setNewMatch({ ...newMatch, teamAName: e.target.value })} className="kb-input text-xs" />
                <input required placeholder="Team A Short (e.g. IND)" value={newMatch.teamAShort} onChange={(e) => setNewMatch({ ...newMatch, teamAShort: e.target.value })} className="kb-input text-xs" />
                <input required placeholder="Team B Name (e.g. England)" value={newMatch.teamBName} onChange={(e) => setNewMatch({ ...newMatch, teamBName: e.target.value })} className="kb-input text-xs" />
                <input required placeholder="Team B Short (e.g. ENG)" value={newMatch.teamBShort} onChange={(e) => setNewMatch({ ...newMatch, teamBShort: e.target.value })} className="kb-input text-xs" />
                <input placeholder="Venue" value={newMatch.venue} onChange={(e) => setNewMatch({ ...newMatch, venue: e.target.value })} className="kb-input text-xs" />
                <select value={newMatch.format} onChange={(e) => setNewMatch({ ...newMatch, format: e.target.value })} className="kb-input text-xs">
                  <option value="T20">T20</option>
                  <option value="ODI">ODI</option>
                  <option value="Test">Test</option>
                </select>
              </div>
              <button type="submit" className="kb-btn-primary text-xs">Create Match</button>
            </form>

            <div className="kb-card p-5 space-y-2 text-xs">
              <h2 className="font-bold text-kb-text">All Database Matches</h2>
              {matchesList.map((m) => (
                <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-kb-border bg-kb-surface px-3 py-2">
                  <div>
                    <p className="font-bold text-kb-text">{m.title} ({m.format})</p>
                    <p className="text-kb-muted">{m.status} · {m.venue}</p>
                  </div>
                  {m.id !== 'demo' && (
                    <button type="button" onClick={() => handleDeleteMatch(m.id)} className="text-kb-danger hover:underline">
                      Delete
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* LIVE MATCH CONTROL */}
        {tab === 'sim' && (
          <section className="kb-card p-5 space-y-4">
            <h2 className="text-base font-bold text-kb-text">Live Match Control — {demoMatch?.title}</h2>
            <p className="text-xs text-kb-muted">
              Status: <strong>{demoMatch?.simulatorEnabled ? 'RUNNING' : 'PAUSED/STOPPED'}</strong> ·
              Innings {demoMatch?.innings} · Seq #{demoMatch?.currentSeq ?? 0} · Cycle #{demoMatch?.cycleId ?? 1}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={simulating} onClick={() => onSimulate('start')} className="kb-btn-primary text-xs">Start / Resume</button>
              <button type="button" disabled={simulating} onClick={() => onSimulate('pause')} className="kb-btn-secondary text-xs">Pause</button>
              <button type="button" disabled={simulating} onClick={() => onSimulate('stop')} className="kb-btn-secondary text-xs">Stop</button>
              <button type="button" disabled={simulating} onClick={() => onSimulate('step')} className="kb-btn-accent text-xs">Step +1 Ball</button>
              <button type="button" disabled={simulating} onClick={() => onSimulate('switch_innings')} className="kb-btn-secondary text-xs">Switch Innings</button>
              <button type="button" disabled={simulating} onClick={() => onSimulate('complete')} className="kb-btn-secondary text-xs">Complete Match</button>
              <button type="button" disabled={simulating} onClick={() => onSimulate('restart')} className="kb-btn-secondary text-xs">Restart New Cycle</button>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-2 text-xs">
              <label htmlFor="sim-speed" className="font-semibold text-kb-text">Simulation Speed (ms):</label>
              <input
                id="sim-speed"
                type="number"
                min={500}
                max={10000}
                step={250}
                value={speedMs}
                onChange={(e) => setSpeedMs(e.target.value)}
                className="kb-input w-28 py-1 text-xs"
              />
              <button type="button" onClick={() => onSimulate('speed', { speedMs: Number(speedMs) })} className="kb-btn-secondary py-1 text-xs">
                Apply Speed
              </button>
            </div>
          </section>
        )}

        {/* TEAMS & PLAYERS CRUD */}
        {tab === 'teams_players' && (
          <div className="grid gap-5 md:grid-cols-2">
            <div className="kb-card p-5 space-y-3 text-xs">
              <h2 className="font-bold text-kb-text">Teams ({teamsList.length})</h2>
              <form onSubmit={handleCreateTeam} className="space-y-2">
                <input required placeholder="Team Name" value={newTeam.name} onChange={(e) => setNewTeam({ ...newTeam, name: e.target.value })} className="kb-input py-1.5 text-xs" />
                <div className="flex gap-2">
                  <input required placeholder="Short (e.g. NZ)" value={newTeam.shortName} onChange={(e) => setNewTeam({ ...newTeam, shortName: e.target.value })} className="kb-input py-1.5 text-xs" />
                  <button type="submit" className="kb-btn-primary py-1.5 text-xs">Add</button>
                </div>
              </form>
              <ul className="max-h-60 space-y-1.5 overflow-y-auto">
                {teamsList.map((t) => (
                  <li key={t.slug} className="flex justify-between rounded-lg bg-kb-surface px-3 py-2">
                    <span><strong>{t.name}</strong> ({t.shortName}) · {t.followerCount} followers</span>
                    <button type="button" onClick={() => handleDeleteTeam(t.slug)} className="text-kb-danger">Delete</button>
                  </li>
                ))}
              </ul>
            </div>

            <div className="kb-card p-5 space-y-3 text-xs">
              <h2 className="font-bold text-kb-text">Players ({playersList.length})</h2>
              <form onSubmit={handleCreatePlayer} className="space-y-2">
                <input required placeholder="Player Name" value={newPlayer.name} onChange={(e) => setNewPlayer({ ...newPlayer, name: e.target.value })} className="kb-input py-1.5 text-xs" />
                <div className="flex gap-2">
                  <input required placeholder="Team slug (ind)" value={newPlayer.teamSlug} onChange={(e) => setNewPlayer({ ...newPlayer, teamSlug: e.target.value })} className="kb-input py-1.5 text-xs" />
                  <select value={newPlayer.role} onChange={(e) => setNewPlayer({ ...newPlayer, role: e.target.value })} className="kb-input py-1.5 text-xs">
                    <option value="batter">Batter</option>
                    <option value="bowler">Bowler</option>
                    <option value="allrounder">Allrounder</option>
                    <option value="wicketkeeper">Keeper</option>
                  </select>
                  <button type="submit" className="kb-btn-primary py-1.5 text-xs">Add</button>
                </div>
              </form>
              <ul className="max-h-60 space-y-1.5 overflow-y-auto">
                {playersList.map((p) => (
                  <li key={p.slug} className="flex justify-between rounded-lg bg-kb-surface px-3 py-2">
                    <span><strong>{p.name}</strong> ({p.role} · {p.teamSlug})</span>
                    <button type="button" onClick={() => handleDeletePlayer(p.slug)} className="text-kb-danger">Delete</button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* TOURNAMENTS */}
        {tab === 'tournaments' && (
          <div className="kb-card p-5 space-y-4 text-xs">
            <h2 className="text-sm font-bold text-kb-text">Tournament Management</h2>
            <form onSubmit={handleCreateTournament} className="flex flex-wrap gap-2">
              <input required placeholder="Tournament Name" value={newTournament.name} onChange={(e) => setNewTournament({ ...newTournament, name: e.target.value })} className="kb-input flex-1 py-1.5 text-xs" />
              <input placeholder="Season" value={newTournament.season} onChange={(e) => setNewTournament({ ...newTournament, season: e.target.value })} className="kb-input w-24 py-1.5 text-xs" />
              <button type="submit" className="kb-btn-primary py-1.5 text-xs">Create</button>
            </form>
            <ul className="space-y-2">
              {tournamentsList.map((t) => (
                <li key={t.slug} className="flex justify-between rounded-xl border border-kb-border bg-kb-surface px-3 py-2">
                  <span><strong>{t.name}</strong> ({t.season} · {t.format})</span>
                  <button type="button" onClick={() => api.adminDeleteTournament(t.slug).then(() => refreshTab('tournaments'))} className="text-kb-danger">Delete</button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* USER MANAGEMENT */}
        {tab === 'users' && (
          <section className="kb-card p-5 space-y-3 overflow-x-auto text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-kb-text">User Management</h2>
              <div className="flex gap-2">
                <input placeholder="Search users..." value={userSearch} onChange={(e) => setUserSearch(e.target.value)} className="kb-input py-1 text-xs" />
                <button type="button" onClick={() => refreshTab('users')} className="kb-btn-secondary py-1 text-xs">Search</button>
              </div>
            </div>
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-kb-border text-kb-muted">
                  <th className="py-2 pr-2">Name</th>
                  <th className="py-2 px-2">Email</th>
                  <th className="py-2 px-2">Role</th>
                  <th className="py-2 px-2">Status</th>
                  <th className="py-2 pl-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-kb-border">
                {usersList.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2 pr-2 font-semibold text-kb-text">{u.name}</td>
                    <td className="py-2 px-2 text-kb-muted">{u.email}</td>
                    <td className="py-2 px-2 uppercase font-bold text-kb-primary">{u.role}</td>
                    <td className="py-2 px-2 uppercase">{u.status || 'active'}</td>
                    <td className="py-2 pl-2 text-right space-x-1.5">
                      <button type="button" onClick={() => api.adminSetUserRole(u.id, u.role === 'admin' ? 'fan' : 'admin').then(() => refreshTab('users'))} className="kb-btn-secondary px-2 py-0.5 text-[11px]">
                        {u.role === 'admin' ? 'Demote' : 'Promote'}
                      </button>
                      <button type="button" onClick={() => api.adminSetUserStatus(u.id, u.status === 'suspended' ? 'active' : 'suspended').then(() => refreshTab('users'))} className="kb-btn-secondary px-2 py-0.5 text-[11px]">
                        {u.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* POLLS */}
        {tab === 'polls' && (
          <div className="space-y-4">
            <PollsPanel polls={polls} user={user} onVote={onVotePoll} onCreate={onCreatePoll} />
            {polls.length > 0 && (
              <div className="kb-card p-4 space-y-2 text-xs">
                <p className="font-bold text-kb-text">Manage Existing Polls</p>
                {polls.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-kb-surface px-3 py-2">
                    <span>{p.question} ({p.closed ? 'Closed' : 'Open'})</span>
                    <div className="flex gap-2">
                      {!p.closed && <button type="button" onClick={() => api.adminClosePoll(p.id).then(() => flash('Poll closed'))} className="text-kb-accent">Close</button>}
                      <button type="button" onClick={() => api.adminDeletePoll(p.id).then(() => flash('Poll deleted'))} className="text-kb-danger">Delete</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* CHAT MODERATION */}
        {tab === 'chat' && (
          <section className="kb-card p-5 space-y-3 text-xs">
            <h2 className="text-sm font-bold text-kb-text">Chat Moderation</h2>
            {chatList.length === 0 ? (
              <p className="text-kb-muted">No chat messages found.</p>
            ) : (
              <ul className="space-y-2">
                {chatList.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-2 rounded-xl border border-kb-border bg-kb-surface px-3 py-2">
                    <span><strong>{m.userName}:</strong> {m.text}</span>
                    <div className="flex gap-2 shrink-0">
                      <button type="button" onClick={() => api.adminWarnUser(m.userId).then(() => flash(`Warned ${m.userName}`))} className="text-kb-accent">Warn</button>
                      <button type="button" onClick={() => api.adminDeleteChat(m.id).then(() => refreshTab('chat'))} className="text-kb-danger inline-flex items-center gap-1">
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* AI & CONTENT */}
        {tab === 'ai' && (
          <section className="kb-card p-5 text-xs space-y-2">
            <h2 className="text-sm font-bold text-kb-text">AI & Content Management</h2>
            <p>Active Provider: <strong>{aiStatus?.provider || 'gemini'}</strong></p>
            <p className="text-kb-muted">Configured: {aiStatus?.configured ? 'Yes (server key active)' : 'No (using deterministic fallback)'}</p>
          </section>
        )}

        {/* REPORTS & ANALYTICS */}
        {tab === 'reports' && (
          <section className="kb-card p-5 space-y-3 text-xs">
            <h2 className="text-sm font-bold text-kb-text">Platform Reports & Engagement</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-kb-surface p-3"><span className="text-kb-muted block">Users</span><strong className="text-lg">{reports?.engagement?.usersTotal ?? 0}</strong></div>
              <div className="rounded-xl bg-kb-surface p-3"><span className="text-kb-muted block">Predictions</span><strong className="text-lg">{reports?.engagement?.predictionsSubmitted ?? 0}</strong></div>
              <div className="rounded-xl bg-kb-surface p-3"><span className="text-kb-muted block">Chat Messages</span><strong className="text-lg">{reports?.engagement?.chatMessages ?? 0}</strong></div>
            </div>
          </section>
        )}

        {/* ACTIVITY LOGS */}
        {tab === 'logs' && (
          <section className="kb-card p-5 space-y-2 text-xs">
            <h2 className="text-sm font-bold text-kb-text">Admin Activity Logs</h2>
            {logs.length === 0 ? (
              <p className="text-kb-muted">No admin actions logged yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {logs.map((l) => (
                  <li key={l.id} className="rounded-lg bg-kb-surface px-3 py-2">
                    <strong>{l.adminName}</strong> · {l.action} ({l.entity}) — {l.details}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* SETTINGS */}
        {tab === 'settings' && settings && (
          <form onSubmit={handleSaveSettings} className="kb-card p-5 space-y-3 text-xs">
            <h2 className="text-sm font-bold text-kb-text">Platform & Moderation Settings</h2>
            <div>
              <label className="block text-kb-muted mb-1">Platform Name</label>
              <input value={settings.platformName || ''} onChange={(e) => setSettings({ ...settings, platformName: e.target.value })} className="kb-input text-xs" />
            </div>
            <div>
              <label className="block text-kb-muted mb-1">Blocked Words (comma separated)</label>
              <input value={blockedWordsText} onChange={(e) => setBlockedWordsText(e.target.value)} className="kb-input text-xs" />
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={Boolean(settings.notificationsEnabled)} onChange={(e) => setSettings({ ...settings, notificationsEnabled: e.target.checked })} />
              Enable platform wicket notifications
            </label>
            <button type="submit" className="kb-btn-primary text-xs">Save Settings</button>
          </form>
        )}
      </div>
    </div>
  );
}
