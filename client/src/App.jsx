import { useEffect, useState } from 'react';
import {
  Activity,
  Award,
  Bell,
  Bot,
  Compass,
  Home,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Radio,
  Shield,
  Sparkles,
  Sun,
  Tv,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from './context/AuthContext.jsx';
import { useTheme } from './context/ThemeContext.jsx';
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
  { id: 'home', label: 'Home', icon: Home },
  { id: 'live', label: 'Live Match', icon: Radio, badge: 'LIVE' },
  { id: 'predictions', label: 'Predictions', icon: Sparkles },
  { id: 'squad', label: 'Squad Zone', icon: Users },
  { id: 'discovery', label: 'Match Centre', icon: Compass },
  { id: 'profile', label: 'My Profile', icon: UserIcon },
  { id: 'admin', label: 'Admin', icon: Shield, adminOnly: true },
];

export default function App() {
  const { user, loading, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [activeNav, setActiveNav] = useState('home');
  const [guestMode, setGuestMode] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);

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
  const [pinnedIds, setPinnedIds] = useState(['demo']);

  // Close mobile drawer or AI modal on Escape
  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        setAiModalOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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
  }, [retryCount, wicketAlerts]);

  // Load leaderboard, chat, summaries, polls, scorecard, insights & user prediction history
  useEffect(() => {
    let active = true;
    api.leaderboard('demo').then((res) => { if (active) setLeaderboard(res.leaderboard || []); }).catch(() => {});
    api.chatHistory('demo').then((res) => { if (active) setChatMessages(res.messages || []); }).catch(() => {});
    api.summaries('demo').then((res) => { if (active) setSummaries(res.summaries || []); }).catch(() => {});
    api.polls('demo').then((res) => { if (active) setPolls(res.polls || []); }).catch(() => {});
    api.scorecard('demo').then((res) => { if (active) setScorecard(res.scorecard || null); }).catch(() => {});
    api.insights('demo').then((res) => { if (active) setInsights(res || null); }).catch(() => {});

    if (user) {
      api.myPredictions('demo').then((res) => {
        if (active) setPredictions(res.predictions || []);
      }).catch(() => {});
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
    if (perm === 'granted') setWicketAlerts(true);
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
          prev.some((b) => b.seq === res.ball.seq) ? prev : [...prev, res.ball].slice(-80)
        );
      }
    } catch (err) {
      setMatchError(err.message || 'Simulation failed');
    } finally {
      setSimulating(false);
    }
  }

  function togglePinMatch(id) {
    setPinnedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  const initials = user?.name
    ? user.name
        .split(' ')
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'KB';

  const inn1 = demoMatch?.scores?.find((s) => s.innings === 1);
  const inn2 = demoMatch?.scores?.find((s) => s.innings === 2);

  const ThemeToggleButton = (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
      title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
      className="inline-flex items-center gap-1.5 rounded-xl border border-kb-border bg-kb-surface px-3 py-1.5 text-xs font-semibold text-kb-text transition hover:border-kb-primary"
    >
      {theme === 'light' ? (
        <>
          <Moon className="h-3.5 w-3.5 text-kb-primary" aria-hidden="true" />
          <span className="hidden sm:inline">Dark</span>
        </>
      ) : (
        <>
          <Sun className="h-3.5 w-3.5 text-kb-accent" aria-hidden="true" />
          <span className="hidden sm:inline">Light</span>
        </>
      )}
    </button>
  );

  // Landing Page (matches hand-drawn wireframe: top bar, Login/Signup left, Matches Live right)
  if (!loading && !user && !guestMode) {
    return (
      <div className="min-h-screen bg-kb-bg text-kb-text">
        <header className="border-b border-kb-border bg-kb-card">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-kb-primary text-kb-primary-fg">
                <Activity className="h-5 w-5" aria-hidden="true" />
              </div>
              <span className="text-lg font-extrabold tracking-tight text-kb-text">
                Krikbuzz <span className="text-kb-accent">Live</span>
              </span>
            </div>

            <nav className="hidden items-center gap-6 text-xs font-semibold text-kb-muted md:flex">
              <a href="#about" className="hover:text-kb-text">About</a>
              <a href="#experience" className="hover:text-kb-text">What can you experience?</a>
              <button
                type="button"
                onClick={() => setGuestMode(true)}
                className="text-kb-primary hover:underline"
              >
                Explore Live Matches →
              </button>
            </nav>

            <div className="flex items-center gap-2">
              {ThemeToggleButton}
              <button
                type="button"
                onClick={() => setGuestMode(true)}
                className="kb-btn-secondary px-3 py-1.5 text-xs"
              >
                Guest View
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto grid max-w-6xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-12 lg:items-start lg:py-12">
          {/* Left column: Login / Signup */}
          <div className="space-y-4 lg:col-span-5">
            <AuthCard onSuccess={() => setActiveNav('home')} />
            <p className="text-center text-xs text-kb-muted">
              Just browsing?{' '}
              <button
                type="button"
                onClick={() => setGuestMode(true)}
                className="font-semibold text-kb-primary underline"
              >
                Continue to live scores as guest
              </button>
            </p>
          </div>

          {/* Right column: Matches Live preview */}
          <div className="space-y-5 lg:col-span-7" id="experience">
            <div className="kb-card p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between">
                <h1 className="text-xl font-extrabold text-kb-text">Matches Live</h1>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-kb-live px-2.5 py-0.5 text-[11px] font-bold uppercase text-white">
                  <span className="h-1.5 w-1.5 rounded-full bg-white" />
                  LIVE
                </span>
              </div>

              {demoMatch ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-kb-border bg-kb-surface p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="text-2xl">{demoMatch.teamA?.flag || '🏏'}</span>
                        <div>
                          <p className="text-xs font-semibold text-kb-muted">{demoMatch.teamA?.name}</p>
                          <p className="text-lg font-extrabold text-kb-text">
                            {inn1 ? `${inn1.runs}/${inn1.wickets}` : '0/0'}{' '}
                            <span className="text-xs font-normal text-kb-muted">({inn1?.overs || '0.0'})</span>
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-kb-muted">VS</span>
                      <div className="flex items-center gap-2.5 text-right">
                        <div>
                          <p className="text-xs font-semibold text-kb-muted">{demoMatch.teamB?.name}</p>
                          <p className="text-lg font-extrabold text-kb-text">
                            {inn2 ? `${inn2.runs}/${inn2.wickets}` : 'Yet to bat'}
                          </p>
                        </div>
                        <span className="text-2xl">{demoMatch.teamB?.flag || '🏏'}</span>
                      </div>
                    </div>
                    <p className="mt-2.5 text-center text-xs font-semibold text-kb-accent">
                      {demoMatch.statusText}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-kb-muted">Connecting to live match stream...</p>
              )}
            </div>

            <div id="about" className="kb-card grid gap-4 p-5 sm:grid-cols-3">
              <div>
                <p className="text-xs font-bold text-kb-primary">Realtime WebSockets</p>
                <p className="mt-1 text-xs text-kb-muted">Sub-second ball-by-ball updates with automatic replay.</p>
              </div>
              <div>
                <p className="text-xs font-bold text-kb-primary">Predict & Win</p>
                <p className="mt-1 text-xs text-kb-muted">Lock over predictions, vote in polls & climb the leaderboard.</p>
              </div>
              <div>
                <p className="text-xs font-bold text-kb-primary">Fact-Grounded AI</p>
                <p className="mt-1 text-xs text-kb-muted">Ask the Match & per-ball commentary backed by stored stats.</p>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Wireframe Sidebar content
  const SidebarContent = (
    <div className="flex h-full flex-col bg-kb-card">
      {/* User header matching wireframe "Side bar design" */}
      <div className="flex items-center justify-between border-b border-kb-border px-4 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-kb-primary text-sm font-bold text-kb-primary-fg">
            {initials}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-kb-text">
              {user ? user.name : 'Guest Fan'}
            </p>
            <p className="text-[11px] uppercase font-semibold text-kb-muted">
              {user ? user.role : 'Read-only'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-kb-muted hover:bg-kb-surface hover:text-kb-text lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Nav links */}
      <nav className="flex-1 space-y-1 px-3 py-3" aria-label="Main navigation">
        {NAV_ITEMS.filter((item) => !item.adminOnly || user?.role === 'admin').map((item) => {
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
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                isActive
                  ? 'bg-kb-primary text-kb-primary-fg'
                  : 'text-kb-muted hover:bg-kb-surface hover:text-kb-text'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </span>
              {item.badge && (
                <span className="rounded-md bg-kb-live px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer status */}
      <div className="border-t border-kb-border p-4 space-y-2">
        <div className="flex items-center justify-between rounded-xl border border-kb-border bg-kb-surface px-3 py-2 text-xs">
          <span className="text-kb-muted">API Health</span>
          <span
            className={`inline-flex items-center gap-1.5 font-semibold ${
              health.state === 'ok'
                ? 'text-kb-success'
                : health.state === 'error'
                  ? 'text-kb-danger'
                  : 'text-kb-accent'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                health.state === 'ok'
                  ? 'bg-kb-success'
                  : health.state === 'error'
                    ? 'bg-kb-danger'
                    : 'bg-kb-accent'
              }`}
            />
            {health.state === 'ok' ? 'ok' : health.state === 'error' ? 'offline' : 'checking'}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-kb-bg text-kb-text">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-xl focus:bg-kb-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-kb-primary-fg"
      >
        Skip to main content
      </a>

      {/* Desktop Collapsible Sidebar */}
      {!sidebarCollapsed && (
        <aside className="hidden w-64 shrink-0 border-r border-kb-border bg-kb-card lg:block">
          <div className="sticky top-0 h-screen">{SidebarContent}</div>
        </aside>
      )}

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] border-r border-kb-border bg-kb-card">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Main Navigation / Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-kb-border bg-kb-card px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-xl border border-kb-border bg-kb-surface p-2 text-kb-text lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden rounded-xl border border-kb-border bg-kb-surface p-2 text-kb-text hover:border-kb-primary lg:inline-flex"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveNav('home')}
              className="flex items-center gap-2 text-left"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-kb-primary text-kb-primary-fg">
                <Activity className="h-4 w-4" aria-hidden="true" />
              </div>
              <span className="text-base font-extrabold tracking-tight text-kb-text">
                Krikbuzz <span className="text-kb-accent">Live</span>
              </span>
            </button>
            <span
              className={`hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold sm:inline-flex ${
                wsStatus === 'connected'
                  ? 'border-kb-success/40 bg-kb-secondary text-kb-text'
                  : 'border-kb-border bg-kb-surface text-kb-muted'
              }`}
              aria-live="polite"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  wsStatus === 'connected' ? 'bg-kb-success' : 'bg-kb-accent'
                }`}
              />
              WS: {wsStatus}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {ThemeToggleButton}

            <button
              type="button"
              onClick={toggleWicketAlerts}
              aria-label={wicketAlerts ? 'Disable wicket notifications' : 'Enable wicket notifications'}
              title={wicketAlerts ? 'Wicket alerts ON' : 'Enable wicket alerts'}
              className={`rounded-xl border p-2 transition ${
                wicketAlerts
                  ? 'border-kb-accent bg-kb-accent text-kb-accent-fg'
                  : 'border-kb-border bg-kb-surface text-kb-muted hover:text-kb-text'
              }`}
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
            </button>

            {user ? (
              <button
                type="button"
                onClick={logout}
                className="kb-btn-secondary px-3 py-1.5 text-xs"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Log out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setGuestMode(false)}
                className="kb-btn-primary px-3.5 py-1.5 text-xs"
              >
                Sign in
              </button>
            )}
          </div>
        </header>

        {/* Page Body */}
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 space-y-6 p-4 pb-24 focus:outline-none sm:p-6 lg:pb-12"
        >
          {matchError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-kb-danger"
            >
              <span>{matchError}</span>
              <button
                type="button"
                onClick={() => setRetryCount((c) => c + 1)}
                className="rounded-lg border border-kb-danger px-3 py-1 text-xs font-semibold"
              >
                Retry
              </button>
            </div>
          )}

          {/* HOME PAGE (Wireframe: Match 1/2 + Pinned Matches + Live Links / Where to Watch) */}
          {activeNav === 'home' && (
            <div className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-12">
                <div className="space-y-4 lg:col-span-8">
                  <h1 className="text-lg font-extrabold text-kb-text">Live & Featured Matches</h1>
                  {matchLoading ? (
                    <div className="kb-card animate-pulse space-y-3 p-6" aria-busy="true">
                      <div className="h-5 w-40 rounded bg-kb-surface" />
                      <div className="h-20 rounded-xl bg-kb-surface" />
                    </div>
                  ) : demoMatch ? (
                    <div className="kb-card p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-kb-live px-2.5 py-0.5 text-[11px] font-bold uppercase text-white">
                          LIVE
                        </span>
                        <button
                          type="button"
                          onClick={() => togglePinMatch(demoMatch.id)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                            pinnedIds.includes(demoMatch.id)
                              ? 'border-kb-accent bg-kb-accent text-kb-accent-fg'
                              : 'border-kb-border bg-kb-surface text-kb-muted'
                          }`}
                        >
                          <Pin className="h-3 w-3" aria-hidden="true" />
                          {pinnedIds.includes(demoMatch.id) ? 'Pinned' : 'Pin Match'}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <p className="text-xs text-kb-muted">{demoMatch.competition}</p>
                          <p className="text-lg font-bold text-kb-text">{demoMatch.title}</p>
                          <p className="mt-1 text-sm font-semibold text-kb-primary">
                            {demoMatch.teamA?.shortName} {inn1 ? `${inn1.runs}/${inn1.wickets} (${inn1.overs})` : '0/0'}
                            {inn2 ? ` · ${demoMatch.teamB?.shortName} ${inn2.runs}/${inn2.wickets} (${inn2.overs})` : ''}
                          </p>
                          <p className="mt-0.5 text-xs text-kb-accent">{demoMatch.statusText}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveNav('live')}
                          className="kb-btn-primary text-xs"
                        >
                          Open Live Match →
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {/* Quick navigation cards */}
                  <div className="grid gap-4 sm:grid-cols-3">
                    <button
                      type="button"
                      onClick={() => setActiveNav('predictions')}
                      className="kb-card p-4 text-left transition hover:border-kb-primary"
                    >
                      <Sparkles className="h-5 w-5 text-kb-accent" aria-hidden="true" />
                      <p className="mt-2 text-sm font-bold text-kb-text">Predictions</p>
                      <p className="mt-0.5 text-xs text-kb-muted">Predict next over & view AI estimates</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveNav('squad')}
                      className="kb-card p-4 text-left transition hover:border-kb-primary"
                    >
                      <Users className="h-5 w-5 text-kb-primary" aria-hidden="true" />
                      <p className="mt-2 text-sm font-bold text-kb-text">Squad Zone</p>
                      <p className="mt-0.5 text-xs text-kb-muted">Fan chat, live polls & leaderboard</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveNav('discovery')}
                      className="kb-card p-4 text-left transition hover:border-kb-primary"
                    >
                      <Compass className="h-5 w-5 text-kb-primary" aria-hidden="true" />
                      <p className="mt-2 text-sm font-bold text-kb-text">Match Centre</p>
                      <p className="mt-0.5 text-xs text-kb-muted">Fixtures, standings & player profiles</p>
                    </button>
                  </div>
                </div>

                {/* Right column: Pinned Matches & Live Links */}
                <div className="space-y-4 lg:col-span-4">
                  <div className="kb-card p-5">
                    <div className="mb-3 flex items-center gap-2">
                      <Pin className="h-4 w-4 text-kb-accent" aria-hidden="true" />
                      <h2 className="text-sm font-bold text-kb-text">Pinned Matches</h2>
                    </div>
                    {pinnedIds.length === 0 ? (
                      <p className="text-xs text-kb-muted">Pin any match to track it here.</p>
                    ) : (
                      <ul className="space-y-2 text-xs">
                        {pinnedIds.map((id) => (
                          <li
                            key={id}
                            className="flex items-center justify-between rounded-xl border border-kb-border bg-kb-surface px-3 py-2"
                          >
                            <span className="font-semibold text-kb-text">
                              {demoMatch?.title || id.toUpperCase()}
                            </span>
                            <button
                              type="button"
                              onClick={() => setActiveNav('live')}
                              className="font-semibold text-kb-primary hover:underline"
                            >
                              View
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="kb-card p-5">
                    <div className="mb-2 flex items-center gap-2">
                      <Tv className="h-4 w-4 text-kb-primary" aria-hidden="true" />
                      <h2 className="text-sm font-bold text-kb-text">Live Links / Where to Watch</h2>
                    </div>
                    <p className="text-xs text-kb-muted">
                      Demo stream runs live 24/7 inside Krikbuzz Live with real-time WebSockets.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* LIVE MATCH PAGE (Wireframe: Scoreboard + Commentary AI + Scorecard & Analysis + Innings Summary) */}
          {activeNav === 'live' && (
            <div className="space-y-6">
              <LiveMatchCard
                match={demoMatch}
                balls={balls}
                isAdmin={user?.role === 'admin'}
                onSimulate={handleSimulate}
                simulating={simulating}
              />
              <div className="grid gap-6 lg:grid-cols-12">
                <div className="lg:col-span-8">
                  <ScorecardPanel scorecard={scorecard} />
                </div>
                <div className="lg:col-span-4">
                  <InningsSummaryCard summaries={summaries} />
                </div>
              </div>
            </div>
          )}

          {/* PREDICTIONS PAGE (Wireframe: AI Estimates + Fan's Estimate + Predict Next Over) */}
          {activeNav === 'predictions' && (
            <div className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-12">
                <div className="lg:col-span-7">
                  <InsightsPanel insights={insights} />
                </div>
                <div className="lg:col-span-5">
                  <LeaderboardCard rows={leaderboard} currentUserId={user?.id} />
                </div>
              </div>
              <PredictionsPanel
                match={demoMatch}
                user={user}
                history={predictions}
                onSubmit={handlePredict}
              />
            </div>
          )}

          {/* SQUAD ZONE / FAN ZONE PAGE (Wireframe: Fan Chat + Live Polls + Leaderboard) */}
          {activeNav === 'squad' && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <ChatRoom
                  messages={chatMessages}
                  user={user}
                  onlineCount={onlineCount}
                  onSend={handleSendChat}
                  onReact={handleReactChat}
                  onPin={handlePinChat}
                />
              </div>
              <div className="lg:col-span-4">
                <PollsPanel
                  polls={polls}
                  user={user}
                  onVote={handleVotePoll}
                  onCreate={handleCreatePoll}
                />
              </div>
              <div className="lg:col-span-3">
                <LeaderboardCard rows={leaderboard} currentUserId={user?.id} />
              </div>
            </div>
          )}

          {/* MATCH CENTRE & DISCOVERY PAGE */}
          {activeNav === 'discovery' && <DiscoveryPanel />}

          {/* ADMIN PAGE (Wireframe: Admin controls for Live match, Predictions, Polls) */}
          {activeNav === 'admin' && user?.role === 'admin' && (
            <div className="space-y-6">
              <section className="kb-card p-5 sm:p-6">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Shield className="h-5 w-5 text-kb-accent" aria-hidden="true" />
                    <h2 className="text-lg font-bold text-kb-text">Admin Control Panel</h2>
                  </div>
                  <span className="rounded-full border border-kb-border bg-kb-secondary px-2.5 py-0.5 text-[11px] font-semibold text-kb-text">
                    Seq #{demoMatch?.currentSeq ?? 0} · Cycle #{demoMatch?.cycleId ?? 1}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={simulating}
                    onClick={() => handleSimulate('step')}
                    className="kb-btn-primary text-xs"
                  >
                    Step +1 Ball
                  </button>
                  <button
                    type="button"
                    disabled={simulating}
                    onClick={() => handleSimulate('start')}
                    className="kb-btn-secondary text-xs"
                  >
                    Start Auto-Simulator
                  </button>
                  <button
                    type="button"
                    disabled={simulating}
                    onClick={() => handleSimulate('stop')}
                    className="kb-btn-secondary text-xs"
                  >
                    Stop Auto-Simulator
                  </button>
                </div>
              </section>
              <PollsPanel
                polls={polls}
                user={user}
                onVote={handleVotePoll}
                onCreate={handleCreatePoll}
              />
            </div>
          )}

          {/* PROFILE PAGE */}
          {activeNav === 'profile' && (
            loading ? (
              <div className="kb-card p-8 text-center text-sm text-kb-muted">
                Checking your session...
              </div>
            ) : user ? (
              <section className="kb-card max-w-xl p-6">
                <h2 className="text-lg font-bold text-kb-text">Signed in as {user.name}</h2>
                <p className="mt-1 text-sm text-kb-muted">{user.email}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <span className="rounded-lg border border-kb-border bg-kb-secondary px-3 py-1 text-xs font-semibold uppercase text-kb-text">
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
              <div className="max-w-md">
                <AuthCard onSuccess={() => setActiveNav('home')} />
              </div>
            )
          )}
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-kb-border bg-kb-card py-2 lg:hidden"
        aria-label="Mobile navigation"
      >
        {NAV_ITEMS.filter((i) => ['home', 'live', 'predictions', 'squad', 'discovery'].includes(i.id)).map(
          (item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveNav(item.id)}
                className={`flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-semibold ${
                  isActive ? 'text-kb-primary' : 'text-kb-muted'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{item.label.split(' ')[0]}</span>
              </button>
            );
          }
        )}
      </nav>

      {/* Floating AI Match Ask Button (Wireframe: bottom-right AI circle) */}
      <button
        type="button"
        onClick={() => setAiModalOpen(true)}
        aria-label="Open AI Match Ask assistant"
        className="fixed bottom-16 right-4 z-40 inline-flex items-center gap-2 rounded-full bg-kb-accent px-4 py-3 text-xs font-bold text-kb-accent-fg shadow-lg transition hover:brightness-105 lg:bottom-6 lg:right-6"
      >
        <Bot className="h-4 w-4" aria-hidden="true" />
        <span>AI Ask</span>
      </button>

      {/* AI Match Ask Modal */}
      {aiModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Ask the Match AI"
        >
          <div className="kb-card relative w-full max-w-lg p-5 sm:p-6">
            <button
              type="button"
              onClick={() => setAiModalOpen(false)}
              aria-label="Close AI assistant"
              className="absolute right-4 top-4 rounded-lg border border-kb-border bg-kb-surface p-1.5 text-kb-muted hover:text-kb-text"
            >
              <X className="h-4 w-4" />
            </button>
            <AskMatchPanel matchId={demoMatch?.id || 'demo'} onAsk={handleAskMatch} />
          </div>
        </div>
      )}
    </div>
  );
}
