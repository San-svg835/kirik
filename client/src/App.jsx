import { useEffect, useState } from 'react';
import {
  Activity,
  Award,
  Bell,
  Home,
  LogOut,
  Menu,
  MessageSquare,
  Radio,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAuth } from './context/AuthContext.jsx';
import { AuthCard } from './components/AuthCard.jsx';
import { LiveMatchCard } from './components/LiveMatchCard.jsx';
import { PredictionsPanel } from './components/PredictionsPanel.jsx';
import { LeaderboardCard } from './components/LeaderboardCard.jsx';
import { ChatRoom } from './components/ChatRoom.jsx';
import { AskMatchPanel } from './components/AskMatchPanel.jsx';
import { InningsSummaryCard } from './components/InningsSummaryCard.jsx';
import { PollsPanel } from './components/PollsPanel.jsx';
import { ScorecardPanel } from './components/ScorecardPanel.jsx';
import { DiscoveryPanel } from './components/DiscoveryPanel.jsx';
import { InsightsPanel } from './components/InsightsPanel.jsx';
import { api } from './services/api.js';
import { createMatchSocket } from './services/wsClient.js';

const NAV_ITEMS = [
  { id: 'home', label: 'Home', icon: Home, ready: true },
  { id: 'live', label: 'Live Matches', icon: Radio, badge: 'LIVE', ready: true },
  { id: 'predict', label: 'Predictions', icon: Sparkles, ready: true },
  { id: 'ask', label: 'Ask the Match', icon: MessageSquare, ready: true },
  { id: 'leaderboard', label: 'Leaderboard', icon: Award, ready: true },
  { id: 'profile', label: 'My Profile', icon: UserIcon, ready: true },
];

export default function App() {
  const { user, loading, logout } = useAuth();
  const [activeNav, setActiveNav] = useState('home');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [health, setHealth] = useState({ state: 'loading', status: '' });
  const [demoMatch, setDemoMatch] = useState(null);
  const [matchLoading, setMatchLoading] = useState(true);
  const [balls, setBalls] = useState([]);
  const [matchError, setMatchError] = useState('');
  const [wsStatus, setWsStatus] = useState('connecting');
  const [simulating, setSimulating] = useState(false);
  const [predictions, setPredictions] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [polls, setPolls] = useState([]);
  const [scorecard, setScorecard] = useState(null);
  const [insights, setInsights] = useState(null);
  const [onlineCount, setOnlineCount] = useState(0);
  const [wicketAlerts, setWicketAlerts] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  // Allow keyboard Escape to close the mobile navigation drawer
  useEffect(() => {
    if (!drawerOpen) return;
    function onKeyDown(e) {
      if (e.key === 'Escape') setDrawerOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  useEffect(() => {
    let active = true;
    api
      .health()
      .then((res) => {
        if (active) setHealth({ state: 'ok', status: res.status });
      })
      .catch(() => {
        if (active) setHealth({ state: 'error', status: 'unreachable' });
      });
    return () => {
      active = false;
    };
  }, []);

  // Load initial match snapshot then stream live via native WebSocket with replay
  useEffect(() => {
    let active = true;
    let socket = null;

    async function initRealtime() {
      let targetMatchId = 'demo';
      if (active) setMatchLoading(true);
      try {
        const listRes = await api.matches();
        const demo = listRes.matches?.find((m) => m.id === 'demo') || listRes.matches?.[0] || null;
        if (!active) return;
        setDemoMatch(demo);
        setMatchError('');
        if (demo) targetMatchId = demo.id;
      } catch (err) {
        if (active) setMatchError(err.message || 'Unable to load live match');
      } finally {
        if (active) setMatchLoading(false);
      }

      if (!active) return;
      socket = createMatchSocket({
        matchId: targetMatchId,
        initialSince: 0,
        onStatusChange: (status) => {
          if (active) setWsStatus(status);
        },
        onMessage: (msg) => {
          if (!active) return;
          if (msg.type === 'presence' && typeof msg.onlineCount === 'number') {
            setOnlineCount(msg.onlineCount);
            return;
          }
          if (msg.type === 'poll_update') {
            setPolls((prev) => {
              const exists = prev.some((p) => p.id === msg.id);
              if (exists) {
                return prev.map((p) =>
                  p.id === msg.id
                    ? { ...msg, userVoteOptionId: msg.userVoteOptionId ?? p.userVoteOptionId }
                    : p
                );
              }
              return [msg, ...prev];
            });
            return;
          }
          if (msg.type === 'chat_update') {
            setChatMessages((prev) => prev.map((m) => (m.id === msg.id ? msg : m)));
            return;
          }
          if (msg.type === 'innings_summary') {
            setSummaries((prev) =>
              prev.some((s) => s.id === msg.id) ? prev : [msg, ...prev].slice(0, 10)
            );
            return;
          }
          if (msg.type === 'commentary' && typeof msg.seq === 'number') {
            setBalls((prev) =>
              prev.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.commentary } : b))
            );
            return;
          }
          if (msg.type === 'chat') {
            setChatMessages((prev) =>
              prev.some((m) => m.id === msg.id) ? prev : [...prev, msg].slice(-100)
            );
            return;
          }
          if (msg.type === 'leaderboard_update') {
            api.leaderboard(targetMatchId).then((res) => {
              if (active) setLeaderboard(res.leaderboard || []);
            }).catch(() => {});
            api.myPredictions(targetMatchId).then((res) => {
              if (active) setPredictions(res.predictions || []);
            }).catch(() => {});
            return;
          }
          if (msg.type === 'ball') {
            if (
              msg.isWicket &&
              typeof window !== 'undefined' &&
              'Notification' in window &&
              Notification.permission === 'granted' &&
              wicketAlerts
            ) {
              try {
                new Notification('WICKET! — Krikbuzz Live', {
                  body: `${msg.bowler} dismisses ${msg.batter} (${msg.wicket?.kind || 'out'}) · ${msg.scoreboard?.runs}/${msg.scoreboard?.wickets}`,
                });
              } catch {
                // ignore notification errors
              }
            }
            setBalls((prev) =>
              prev.some((b) => b.seq === msg.seq) ? prev : [...prev, msg].slice(-80)
            );
            setDemoMatch((prev) => {
              if (!prev) return prev;
              const nextScores = (prev.scores || []).map((s) =>
                s.innings === msg.innings ? { ...s, ...msg.scoreboard } : s
              );
              const exists = nextScores.some((s) => s.innings === msg.innings);
              if (!exists && msg.scoreboard) {
                nextScores.push({
                  innings: msg.innings,
                  battingTeam: msg.innings === 1 ? prev.teamA?.shortName : prev.teamB?.shortName,
                  bowlingTeam: msg.innings === 1 ? prev.teamB?.shortName : prev.teamA?.shortName,
                  ...msg.scoreboard,
                });
              }
              return {
                ...prev,
                cycleId: msg.cycleId ?? prev.cycleId,
                currentSeq: msg.seq,
                innings: msg.innings ?? prev.innings,
                phase: msg.phase ?? prev.phase,
                target: msg.target !== undefined ? msg.target : prev.target,
                statusText: msg.statusText ?? prev.statusText,
                scores: nextScores,
              };
            });
          }
        },
      });
    }

    initRealtime();
    return () => {
      active = false;
      socket?.close();
    };
  }, [retryCount]);

  // Load leaderboard & user prediction history
  useEffect(() => {
    let active = true;
    api
      .leaderboard('demo')
      .then((res) => {
        if (active) setLeaderboard(res.leaderboard || []);
      })
      .catch(() => {});

    api
      .chatHistory('demo')
      .then((res) => {
        if (active) setChatMessages(res.messages || []);
      })
      .catch(() => {});

    api
      .summaries('demo')
      .then((res) => {
        if (active) setSummaries(res.summaries || []);
      })
      .catch(() => {});

    api
      .polls('demo')
      .then((res) => {
        if (active) setPolls(res.polls || []);
      })
      .catch(() => {});

    api
      .scorecard('demo')
      .then((res) => {
        if (active) setScorecard(res.scorecard || null);
      })
      .catch(() => {});

    api
      .insights('demo')
      .then((res) => {
        if (active) setInsights(res || null);
      })
      .catch(() => {});

    if (user) {
      api
        .myPredictions('demo')
        .then((res) => {
          if (active) setPredictions(res.predictions || []);
        })
        .catch(() => {});
    } else {
      setPredictions([]);
    }
    return () => {
      active = false;
    };
  }, [user]);

  async function toggleWicketAlerts() {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (wicketAlerts) {
      setWicketAlerts(false);
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setWicketAlerts(true);
    }
  }

  async function handleAskMatch(question, matchId = 'demo') {
    return api.askMatch(matchId, question);
  }

  async function handleSendChat(text, extras = {}) {
    const res = await api.sendChat('demo', text, extras);
    if (res.message) {
      setChatMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message].slice(-100)
      );
    }
  }

  async function handleReactChat(msgId, emoji) {
    const res = await api.reactChat('demo', msgId, emoji);
    if (res.message) {
      setChatMessages((prev) => prev.map((m) => (m.id === res.message.id ? res.message : m)));
    }
  }

  async function handlePinChat(msgId, isPinned) {
    const res = await api.pinChat('demo', msgId, isPinned);
    if (res.message) {
      setChatMessages((prev) => prev.map((m) => (m.id === res.message.id ? res.message : m)));
    }
  }

  async function handleCreatePoll(payload) {
    const res = await api.createPoll('demo', payload);
    if (res.poll) {
      setPolls((prev) => (prev.some((p) => p.id === res.poll.id) ? prev : [res.poll, ...prev]));
    }
  }

  async function handleVotePoll(pollId, optionId) {
    const res = await api.votePoll('demo', pollId, optionId);
    if (res.poll) {
      setPolls((prev) => prev.map((p) => (p.id === res.poll.id ? res.poll : p)));
    }
  }

  async function handlePredict(payload) {
    const res = await api.predict('demo', payload);
    if (res.prediction) {
      setPredictions((prev) => [res.prediction, ...prev]);
    }
  }

  async function handleSimulate(action = 'step') {
    setSimulating(true);
    try {
      const res = await api.simulate('demo', action);
      if (res.match) setDemoMatch(res.match);
      if (res.ball) {
        setBalls((prev) =>
          prev.some((b) => b.seq === res.ball.seq) ? prev : [...prev, res.ball].slice(-60)
        );
      }
    } catch (err) {
      setMatchError(err.message || 'Simulation failed');
    } finally {
      setSimulating(false);
    }
  }

  const initials = user?.name
    ? user.name
        .split(' ')
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'KB';

  const SidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand */}
      <div className="flex items-center justify-between px-4 py-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-glow">
            <Activity className="h-5 w-5 text-white" aria-hidden="true" />
          </div>
          <div className="leading-tight">
            <span className="block text-base font-extrabold tracking-tight text-white">
              Krikbuzz
            </span>
            <span className="block text-xs font-bold tracking-wide text-violet-400">Live</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-kb-muted hover:bg-kb-surface hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Nav links */}
      <nav className="flex-1 space-y-1 px-3 py-2" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                setActiveNav(item.id);
                setDrawerOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                isActive
                  ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-glow'
                  : 'text-kb-muted hover:bg-kb-surface hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </span>
              {item.badge && (
                <span className="rounded-md bg-kb-live px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                  {item.badge}
                </span>
              )}
              {!item.ready && !item.badge && (
                <span className="text-[10px] font-medium text-kb-muted/70">Soon</span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer status */}
      <div className="border-t border-kb-border/60 p-4">
        <div className="flex items-center justify-between rounded-xl border border-kb-border/70 bg-kb-bg/60 px-3 py-2 text-xs">
          <span className="text-kb-muted">API Health</span>
          <span
            className={`inline-flex items-center gap-1.5 font-semibold ${
              health.state === 'ok'
                ? 'text-emerald-400'
                : health.state === 'error'
                  ? 'text-red-400'
                  : 'text-amber-300'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                health.state === 'ok'
                  ? 'bg-emerald-400'
                  : health.state === 'error'
                    ? 'bg-red-400'
                    : 'bg-amber-300'
              }`}
            />
            {health.state === 'ok'
              ? 'ok'
              : health.state === 'error'
                ? 'offline'
                : 'checking'}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-kb-bg text-kb-text">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-xl focus:bg-violet-600 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-kb-border/60 bg-kb-sidebar lg:block">
        <div className="sticky top-0 h-screen">{SidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] border-r border-kb-border bg-kb-sidebar">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-kb-border/60 bg-kb-bg/90 px-4 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-xl border border-kb-border bg-kb-surface p-2 text-kb-text lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:block">
              <p className="text-xs font-medium text-kb-muted">
                Live Cricket Platform
              </p>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold text-white">Krikbuzz Live</h1>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                    wsStatus === 'connected'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : wsStatus === 'reconnecting'
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                        : 'border-kb-border bg-kb-surface text-kb-muted'
                  }`}
                  aria-live="polite"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      wsStatus === 'connected'
                        ? 'bg-emerald-400'
                        : wsStatus === 'reconnecting'
                          ? 'bg-amber-300'
                          : 'bg-slate-400'
                    }`}
                  />
                  WS: {wsStatus}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleWicketAlerts}
              aria-label={wicketAlerts ? 'Disable wicket notifications' : 'Enable wicket notifications'}
              title={wicketAlerts ? 'Wicket alerts ON' : 'Enable wicket alerts'}
              className={`rounded-xl border p-2 transition ${
                wicketAlerts
                  ? 'border-violet-400 bg-violet-600/25 text-violet-200'
                  : 'border-kb-border bg-kb-surface text-kb-muted hover:text-white'
              }`}
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
            </button>
            {user ? (
              <>
                <div className="flex items-center gap-2.5 rounded-full border border-kb-border bg-kb-surface py-1 pl-1 pr-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-xs font-bold text-white">
                    {initials}
                  </span>
                  <span className="hidden text-sm font-medium text-white sm:inline">
                    {user.name}
                  </span>
                  <span className="rounded-md bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-violet-300">
                    {user.role}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={logout}
                  className="kb-btn-secondary px-3 py-1.5 text-xs"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Log out</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setActiveNav('profile')}
                className="kb-btn-primary px-3.5 py-1.5 text-xs"
              >
                Sign in
              </button>
            )}
          </div>
        </header>

        {/* Page body */}
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 space-y-6 p-4 pb-24 focus:outline-none sm:p-6 lg:pb-8"
        >
          {/* Hero banner matching reference theme */}
          <section className="relative overflow-hidden rounded-3xl border border-kb-border/70 bg-gradient-to-r from-[#171b3d] via-[#241f57] to-[#131936] p-6 sm:p-8">
            <div
              className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-violet-600/25 blur-3xl"
              aria-hidden="true"
            />
            <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/30 bg-violet-500/15 px-3 py-1 text-xs font-semibold text-violet-300">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Live Cricket Platform
                </span>
                <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                  Krikbuzz Live
                </h2>
                <p className="mt-1 text-lg font-medium text-kb-muted">
                  Feel the Cricket. <span className="font-bold text-violet-400">Live!</span>
                </p>
              </div>
              <div className="kb-card flex items-center gap-3 p-4">
                <ShieldCheck className="h-8 w-8 text-emerald-400" aria-hidden="true" />
                <div>
                  <p className="text-xs font-medium text-kb-muted">Backend Status</p>
                  <p className="text-sm font-bold text-white">
                    {health.state === 'ok'
                      ? 'Healthy (status: ok)'
                      : health.state === 'error'
                        ? 'Server unreachable'
                        : 'Checking health...'}
                  </p>
                </div>
              </div>
            </div>
          </section>

          {activeNav === 'profile' ? (
            loading ? (
              <div className="kb-card p-8 text-center text-sm text-kb-muted">
                Checking your session...
              </div>
            ) : user ? (
              <section className="kb-card max-w-xl p-6">
                <h3 className="text-lg font-bold text-white">Signed in as {user.name}</h3>
                <p className="mt-1 text-sm text-kb-muted">{user.email}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <span className="rounded-lg border border-violet-500/40 bg-violet-500/15 px-3 py-1 text-xs font-semibold uppercase text-violet-300">
                    Role: {user.role}
                  </span>
                  <span className="rounded-lg border border-kb-border bg-kb-surface px-3 py-1 text-xs text-kb-muted">
                    Authenticated via Bearer JWT
                  </span>
                </div>
                <button type="button" onClick={logout} className="kb-btn-secondary mt-5">
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Log out
                </button>
              </section>
            ) : (
              <AuthCard onSuccess={() => setActiveNav('home')} />
            )
          ) : activeNav === 'predict' ? (
            <div className="grid gap-6 lg:grid-cols-2">
              <PredictionsPanel
                match={demoMatch}
                user={user}
                history={predictions}
                onSubmit={handlePredict}
              />
              <LeaderboardCard rows={leaderboard} currentUserId={user?.id} />
            </div>
          ) : activeNav === 'ask' ? (
            <AskMatchPanel matchId={demoMatch?.id || 'demo'} onAsk={handleAskMatch} />
          ) : activeNav === 'leaderboard' ? (
            <LeaderboardCard rows={leaderboard} currentUserId={user?.id} />
          ) : (
            <div className="space-y-6">
              {matchError && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
                >
                  <span>{matchError}</span>
                  <button
                    type="button"
                    onClick={() => setRetryCount((c) => c + 1)}
                    className="rounded-lg border border-amber-400/50 bg-amber-500/20 px-3 py-1 text-xs font-semibold text-amber-100 hover:bg-amber-500/30"
                  >
                    Retry
                  </button>
                </div>
              )}
              {matchLoading ? (
                <div
                  className="kb-card animate-pulse space-y-4 p-6"
                  aria-busy="true"
                  aria-label="Loading live match"
                >
                  <div className="h-5 w-40 rounded bg-kb-surface" />
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="h-16 rounded-xl bg-kb-surface" />
                    <div className="h-16 rounded-xl bg-kb-surface" />
                    <div className="h-16 rounded-xl bg-kb-surface" />
                  </div>
                  <div className="h-2 w-full rounded bg-kb-surface" />
                </div>
              ) : (
                <LiveMatchCard
                  match={demoMatch}
                  balls={balls}
                  isAdmin={user?.role === 'admin'}
                  onSimulate={handleSimulate}
                  simulating={simulating}
                />
              )}
              <InningsSummaryCard summaries={summaries} />
              <ScorecardPanel scorecard={scorecard} />
              <InsightsPanel insights={insights} />
              <DiscoveryPanel />
              <div className="grid gap-6 lg:grid-cols-2">
                <PredictionsPanel
                  match={demoMatch}
                  user={user}
                  history={predictions}
                  onSubmit={handlePredict}
                />
                <LeaderboardCard rows={leaderboard} currentUserId={user?.id} />
              </div>
              <div className="grid gap-6 lg:grid-cols-2">
                <ChatRoom
                  messages={chatMessages}
                  user={user}
                  onlineCount={onlineCount}
                  onSend={handleSendChat}
                  onReact={handleReactChat}
                  onPin={handlePinChat}
                />
                <div className="space-y-6">
                  <PollsPanel
                    polls={polls}
                    user={user}
                    onVote={handleVotePoll}
                    onCreate={handleCreatePoll}
                  />
                  <AskMatchPanel matchId={demoMatch?.id || 'demo'} onAsk={handleAskMatch} />
                </div>
              </div>
              {!user && activeNav === 'home' && <AuthCard onSuccess={() => setActiveNav('home')} />}
            </div>
          )}
        </main>
      </div>

      {/* Mobile bottom nav */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-kb-border/70 bg-kb-sidebar/95 py-2 backdrop-blur-md lg:hidden"
        aria-label="Mobile navigation"
      >
        {NAV_ITEMS.filter((i) => ['home', 'live', 'predict', 'profile'].includes(i.id)).map(
          (item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveNav(item.id)}
                className={`flex flex-col items-center gap-1 rounded-lg px-3 py-1 text-[11px] font-medium ${
                  isActive ? 'text-violet-400' : 'text-kb-muted'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{item.label.split(' ')[0]}</span>
              </button>
            );
          }
        )}
      </nav>
    </div>
  );
}
