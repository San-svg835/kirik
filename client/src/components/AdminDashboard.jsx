import { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  FileText,
  MessageSquare,
  Play,
  Shield,
  Trash2,
  Users,
  Vote,
} from 'lucide-react';
import { api } from '../services/api.js';
import { PollsPanel } from './PollsPanel.jsx';

const ADMIN_TABS = [
  { id: 'overview', label: 'Dashboard', icon: Activity },
  { id: 'sim', label: 'Live Match Control', icon: Play },
  { id: 'users', label: 'User Management', icon: Users },
  { id: 'polls', label: 'Poll Management', icon: Vote },
  { id: 'chat', label: 'Chat Moderation', icon: MessageSquare },
  { id: 'ai', label: 'AI & Content', icon: Bot },
  { id: 'logs', label: 'Activity Logs', icon: FileText },
];

export function AdminDashboard({
  demoMatch,
  polls,
  user,
  onSimulate,
  simulating,
  onCreatePoll,
  onVotePoll,
}) {
  const [tab, setTab] = useState('overview');
  const [overview, setOverview] = useState(null);
  const [usersList, setUsersList] = useState([]);
  const [chatList, setChatList] = useState([]);
  const [aiStatus, setAiStatus] = useState(null);
  const [logs, setLogs] = useState([]);
  const [error, setError] = useState('');

  async function refreshTab(target = tab) {
    setError('');
    try {
      if (target === 'overview') {
        const res = await api.adminOverview();
        setOverview(res);
      } else if (target === 'users') {
        const res = await api.adminUsers();
        setUsersList(res.users || []);
      } else if (target === 'chat') {
        const res = await api.adminChat();
        setChatList(res.messages || []);
      } else if (target === 'ai') {
        const res = await api.adminAiStatus();
        setAiStatus(res);
      } else if (target === 'logs') {
        const res = await api.adminLogs();
        setLogs(res.logs || []);
      }
    } catch (err) {
      setError(err.message || 'Admin request failed');
    }
  }

  useEffect(() => {
    refreshTab(tab);
  }, [tab]);

  async function handleRoleChange(id, nextRole) {
    try {
      await api.adminSetUserRole(id, nextRole);
      refreshTab('users');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteChat(id) {
    try {
      await api.adminDeleteChat(id);
      refreshTab('chat');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleClosePoll(pollId) {
    try {
      await api.adminClosePoll(pollId);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="space-y-6">
      <section className="kb-card p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-kb-accent" aria-hidden="true" />
            <h1 className="text-lg font-extrabold text-kb-text">Krikbuzz Admin Dashboard</h1>
          </div>
          <span className="rounded-full border border-kb-border bg-kb-secondary px-3 py-1 text-xs font-semibold text-kb-text">
            Signed in as Admin: {user?.name}
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-kb-border pb-3">
          {ADMIN_TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  tab === t.id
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

        {error && (
          <p role="alert" className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-kb-danger">
            {error}
          </p>
        )}
      </section>

      {tab === 'overview' && (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: 'Registered Users', val: overview?.stats?.users ?? '—' },
            { label: 'Live Matches', val: overview?.stats?.liveMatches ?? '—' },
            { label: 'Active Polls', val: overview?.stats?.activePolls ?? '—' },
            { label: 'Total Predictions', val: overview?.stats?.totalPredictions ?? '—' },
          ].map((s) => (
            <div key={s.label} className="kb-card p-5">
              <p className="text-xs text-kb-muted">{s.label}</p>
              <p className="mt-1 text-2xl font-extrabold text-kb-text">{s.val}</p>
            </div>
          ))}
        </section>
      )}

      {tab === 'sim' && (
        <section className="kb-card p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-bold text-kb-text">Live Match Control ({demoMatch?.title})</h2>
          <p className="text-xs text-kb-muted">
            Current Seq #{demoMatch?.currentSeq ?? 0} · Cycle #{demoMatch?.cycleId ?? 1} · {demoMatch?.statusText}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={simulating} onClick={() => onSimulate('step')} className="kb-btn-accent text-xs">
              Step +1 Ball
            </button>
            <button type="button" disabled={simulating} onClick={() => onSimulate('start')} className="kb-btn-primary text-xs">
              Start Auto-Simulator
            </button>
            <button type="button" disabled={simulating} onClick={() => onSimulate('stop')} className="kb-btn-secondary text-xs">
              Pause Auto-Simulator
            </button>
          </div>
        </section>
      )}

      {tab === 'users' && (
        <section className="kb-card p-5 sm:p-6 overflow-x-auto">
          <h2 className="mb-3 text-base font-bold text-kb-text">User Management</h2>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-kb-border text-kb-muted">
                <th className="py-2 pr-2">Name</th>
                <th className="py-2 px-2">Email</th>
                <th className="py-2 px-2">Role</th>
                <th className="py-2 pl-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-kb-border">
              {usersList.map((u) => (
                <tr key={u.id}>
                  <td className="py-2 pr-2 font-semibold text-kb-text">{u.name}</td>
                  <td className="py-2 px-2 text-kb-muted">{u.email}</td>
                  <td className="py-2 px-2 uppercase font-bold text-kb-primary">{u.role}</td>
                  <td className="py-2 pl-2 text-right">
                    <button
                      type="button"
                      onClick={() => handleRoleChange(u.id, u.role === 'admin' ? 'fan' : 'admin')}
                      className="kb-btn-secondary px-2.5 py-1 text-[11px]"
                    >
                      Make {u.role === 'admin' ? 'Fan' : 'Admin'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'polls' && (
        <div className="space-y-4">
          <PollsPanel polls={polls} user={user} onVote={onVotePoll} onCreate={onCreatePoll} />
          {polls.some((p) => !p.closed) && (
            <div className="kb-card p-4 space-y-2 text-xs">
              <p className="font-semibold text-kb-text">Close Active Polls</p>
              <div className="flex flex-wrap gap-2">
                {polls.filter((p) => !p.closed).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleClosePoll(p.id)}
                    className="kb-btn-secondary px-3 py-1 text-xs"
                  >
                    Close: {p.question}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'chat' && (
        <section className="kb-card p-5 sm:p-6 space-y-3">
          <h2 className="text-base font-bold text-kb-text">Chat Moderation</h2>
          {chatList.length === 0 ? (
            <p className="text-xs text-kb-muted">No chat messages found.</p>
          ) : (
            <ul className="space-y-2 text-xs">
              {chatList.map((m) => (
                <li
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-kb-border bg-kb-surface px-3 py-2"
                >
                  <span className="text-kb-text">
                    <strong>{m.userName}:</strong> {m.text}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteChat(m.id)}
                    className="text-kb-danger hover:underline inline-flex items-center gap-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'ai' && (
        <section className="kb-card p-5 sm:p-6 text-xs space-y-2">
          <h2 className="text-base font-bold text-kb-text">AI Provider Status</h2>
          <p className="text-kb-text">
            Active Provider: <strong>{aiStatus?.provider || 'gemini'}</strong>
          </p>
          <p className="text-kb-muted">
            Configured: {aiStatus?.configured ? 'Yes (key set on server)' : 'No (using deterministic templates/fallbacks)'}
          </p>
        </section>
      )}

      {tab === 'logs' && (
        <section className="kb-card p-5 sm:p-6 space-y-2 text-xs">
          <h2 className="text-base font-bold text-kb-text">Admin Activity Logs</h2>
          {logs.length === 0 ? (
            <p className="text-kb-muted">No admin actions logged yet.</p>
          ) : (
            <ul className="space-y-1.5">
              {logs.map((l) => (
                <li key={l.id} className="rounded-lg border border-kb-border bg-kb-surface px-3 py-2">
                  <strong>{l.adminName}</strong> · {l.action} ({l.entity}) — {l.details}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
