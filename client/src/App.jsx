import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Bot,
  Compass,
  Download,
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
import { PollsPanel } from './components/PollsPanel.jsx';
import { DiscoveryPanel } from './components/DiscoveryPanel.jsx';
import { InsightsPanel } from './components/InsightsPanel.jsx';
import { SquadGroupsPanel } from './components/SquadGroupsPanel.jsx';
import { AdminDashboard } from './components/AdminDashboard.jsx';
import { TeamFlag } from './components/TeamFlag.jsx';
import { KrikbuzzLogo } from './components/KrikbuzzLogo.jsx';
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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState(null);
  const [installFeedback, setInstallFeedback] = useState('');

  const [health, setHealth] = useState({ state: 'loading', status: '' });
  const [demoMatch, setDemoMatch] = useState(null);
  const [secondPreview, setSecondPreview] = useState(null);
  const [matchLoading, setMatchLoading] = useState(true);
  const [balls, setBalls] = useState([]);
  const [matchError, setMatchError] = useState('');
  const [wsStatus, setWsStatus] = useState('connecting');
  const [simulating, setSimulating] = useState(false);

  const [predictions, setPredictions] = useState([]);
  const [predictionSummary, setPredictionSummary] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [polls, setPolls] = useState([]);
  const [scorecard, setScorecard] = useState(null);
  const [insights, setInsights] = useState(null);
  const [onlineCount, setOnlineCount] = useState(0);
  const [wicketAlerts, setWicketAlerts] = useState(() => {
    try {
      return localStorage.getItem('krikbuzz_wicket_alerts') === 'true';
    } catch {
      return false;
    }
  });
  const [following, setFollowing] = useState({ teams: [], players: [] });
  const [followTab, setFollowTab] = useState('teams');
  const [retryCount, setRetryCount] = useState(0);
  const [pinnedIds, setPinnedIds] = useState(['demo']);
  const lastNotifiedSeqRef = useRef(0);
  const simActiveRef = useRef(true);

  // Capture PWA beforeinstallprompt so we can show an Install App button
  useEffect(() => {
    function onBeforeInstall(e) {
      e.preventDefault();
      setDeferredInstallPrompt(e);
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  async function handleInstallPwa() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        setDeferredInstallPrompt(null);
        setInstallFeedback('App installed!');
      }
      return;
    }
    setInstallFeedback('Use your browser menu → "Install Krikbuzz Live" or "Add to Home Screen".');
    setTimeout(() => setInstallFeedback(''), 5000);
  }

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

  // Load initial match snapshot + second preview, then stream live via native WebSocket
  useEffect(() => {
    let active = true;
    let socket = null;

    async function initRealtime() {
      let targetMatchId = 'demo';
      if (active) setMatchLoading(true);
      try {
        const [listRes, dirRes] = await Promise.all([
          api.matches(),
          api.directoryMatches({ status: 'upcoming' }).catch(() => ({ matches: [] })),
        ]);
        const demo = listRes.matches?.find((m) => m.id === 'demo') || listRes.matches?.[0] || null;
        if (!active) return;
        setDemoMatch(demo);
        simActiveRef.current = Boolean(demo?.simulatorEnabled && demo?.phase !== 'completed');
        setSecondPreview(dirRes.matches?.[0] || null);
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
          if (msg.type === 'sim_status') {
            simActiveRef.current = Boolean(msg.simulatorEnabled && msg.phase !== 'completed');
            setDemoMatch((prev) =>
              prev
                ? {
                    ...prev,
                    simulatorEnabled: msg.simulatorEnabled,
                    simulationSpeedMs: msg.simulationSpeedMs ?? prev.simulationSpeedMs,
                    status: msg.status ?? prev.status,
                    phase: msg.phase ?? prev.phase,
                    innings: msg.innings ?? prev.innings,
                    statusText: msg.statusText ?? prev.statusText,
                  }
                : prev
            );
            return;
          }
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
            api.leaderboard(targetMatchId).then((res) => { if (active) setLeaderboard(res.leaderboard || []); }).catch(() => {});
            api.predictionSummary(targetMatchId).then((res) => { if (active) setPredictionSummary(res.summary || null); }).catch(() => {});
            api.myPredictions(targetMatchId).then((res) => { if (active) setPredictions(res.predictions || []); }).catch(() => {});
            return;
          }
          if (msg.type === 'ball') {
            if (
              msg.isWicket &&
              simActiveRef.current &&
              msg.simulatorEnabled !== false &&
              msg.seq > lastNotifiedSeqRef.current &&
              typeof window !== 'undefined' &&
              'Notification' in window &&
              Notification.permission === 'granted' &&
              wicketAlerts
            ) {
              lastNotifiedSeqRef.current = msg.seq;
              try {
                new Notification('WICKET! — Krikbuzz Live', {
                  body: `${msg.bowler} dismisses ${msg.batter} (${msg.wicket?.kind || 'out'}) · ${msg.scoreboard?.runs}/${msg.scoreboard?.wickets}`,
                });
              } catch {
                // ignore notification errors
              }
            }
            api.scorecard(targetMatchId).then((res) => { if (active) setScorecard(res.scorecard || null); }).catch(() => {});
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

  // Load authenticated data
  useEffect(() => {
    let active = true;
    api.leaderboard('demo').then((res) => { if (active) setLeaderboard(res.leaderboard || []); }).catch(() => {});
    api.predictionSummary('demo').then((res) => { if (active) setPredictionSummary(res.summary || null); }).catch(() => {});
    api.chatHistory('demo').then((res) => { if (active) setChatMessages(res.messages || []); }).catch(() => {});
    api.summaries('demo').then((res) => { if (active) setSummaries(res.summaries || []); }).catch(() => {});
    api.polls('demo').then((res) => { if (active) setPolls(res.polls || []); }).catch(() => {});
    api.scorecard('demo').then((res) => { if (active) setScorecard(res.scorecard || null); }).catch(() => {});
    api.insights('demo').then((res) => { if (active) setInsights(res || null); }).catch(() => {});

    if (user) {
      api.myPredictions('demo').then((res) => {
        if (active) setPredictions(res.predictions || []);
      }).catch(() => {});
      api.following().then((res) => {
        if (active) setFollowing({ teams: res.teams || [], players: res.players || [] });
      }).catch(() => {});
    } else {
      setPredictions([]);
      setFollowing({ teams: [], players: [] });
    }
    return () => {
      active = false;
    };
  }, [user]);

  async function refreshFollowing() {
    if (!user) return;
    try {
      const res = await api.following();
      setFollowing({ teams: res.teams || [], players: res.players || [] });
    } catch {
      // ignore
    }
  }

  async function toggleWicketAlerts() {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (wicketAlerts) {
      setWicketAlerts(false);
      try { localStorage.setItem('krikbuzz_wicket_alerts', 'false'); } catch {}
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setWicketAlerts(true);
      try { localStorage.setItem('krikbuzz_wicket_alerts', 'true'); } catch {}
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
      api.predictionSummary('demo').then((s) => setPredictionSummary(s.summary || null)).catch(() => {});
    }
  }

  async function handleSimulate(action = 'step', extraBody = {}) {
    setSimulating(true);
    try {
      const res = await api.simulate('demo', { action, ...extraBody });
      if (res.match) {
        setDemoMatch(res.match);
        simActiveRef.current = Boolean(res.match.simulatorEnabled && res.match.phase !== 'completed');
      }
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

  const InstallPwaButton = (
    <button
      type="button"
      onClick={handleInstallPwa}
      title="Install Krikbuzz Live App"
      className="inline-flex items-center gap-1.5 rounded-xl border border-kb-border bg-kb-surface px-3 py-1.5 text-xs font-semibold text-kb-text transition hover:border-kb-primary"
    >
      <Download className="h-3.5 w-3.5 text-kb-accent" aria-hidden="true" />
      <span className="hidden sm:inline">Install App</span>
    </button>
  );

  // PUBLIC LANDING PAGE (Strict Auth Gate: unauthenticated users only see Landing / Login / Signup)
  if (!loading && !user) {
    return (
      <div className="min-h-screen bg-kb-bg text-kb-text">
        <header className="border-b border-kb-border bg-kb-card">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
            <KrikbuzzLogo />

            <nav className="hidden items-center gap-6 text-xs font-semibold text-kb-muted md:flex">
              <a href="#matches-preview" className="hover:text-kb-text">Live Matches</a>
              <a href="#about" className="hover:text-kb-text">About</a>
            </nav>

            <div className="flex items-center gap-2">
              {InstallPwaButton}
              {ThemeToggleButton}
              <a href="#auth-section" className="kb-btn-primary px-3.5 py-1.5 text-xs">
                Login / Sign Up
              </a>
            </div>
          </div>
        </header>

        {installFeedback && (
          <div className="border-b border-kb-border bg-kb-secondary px-4 py-2 text-center text-xs font-medium text-kb-text">
            {installFeedback}
          </div>
        )}

        {/* Cricket Stadium Banner Background behind Auth & Hero */}
        <section
          id="auth-section"
          className="relative overflow-hidden border-b border-kb-border bg-cover bg-center"
          style={{
            backgroundImage:
              theme === 'dark'
                ? 'linear-gradient(rgba(17,19,21,0.78), rgba(17,19,21,0.92)), url(/cricket-banner.jpg)'
                : 'linear-gradient(rgba(247,242,232,0.82), rgba(247,242,232,0.92)), url(/cricket-banner.jpg)',
          }}
        >
          <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:items-center lg:py-14">
            {/* Left: Sign In / Sign Up */}
            <div className="lg:col-span-5">
              <AuthCard onSuccess={(u) => setActiveNav(u?.role === 'admin' ? 'admin' : 'home')} />
            </div>

            {/* Right: Hero + 2 Live Match Previews */}
            <div className="space-y-5 lg:col-span-7" id="matches-preview">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-kb-border bg-kb-card px-3 py-1 text-xs font-bold text-kb-primary">
                  Live Cricket Platform
                </span>
                <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-kb-text sm:text-4xl">
                  Every Ball. Every Prediction. <span className="text-kb-accent">Live.</span>
                </h1>
                <p className="mt-2 text-sm text-kb-muted">
                  Sign in to unlock real-time ball-by-ball scorecards, match analysis, AI insights, fan predictions, and Squad Zone communities.
                </p>
              </div>

              {/* Exactly TWO Match Previews */}
              <div className="grid gap-4 sm:grid-cols-2">
                {/* Preview 1: Live Demo Match */}
                <div className="kb-card p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-kb-muted">
                      {demoMatch?.competition || 'Krikbuzz Live Demo Cup'}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-kb-live px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                      LIVE
                    </span>
                  </div>
                  {demoMatch ? (
                    <>
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <TeamFlag code={demoMatch.teamA?.shortName} name={demoMatch.teamA?.name} size="sm" />
                          <span className="font-bold text-kb-text">{demoMatch.teamA?.shortName}</span>
                        </div>
                        <span className="font-extrabold text-kb-text">
                          {inn1 ? `${inn1.runs}/${inn1.wickets} (${inn1.overs})` : '0/0'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <TeamFlag code={demoMatch.teamB?.shortName} name={demoMatch.teamB?.name} size="sm" />
                          <span className="font-bold text-kb-text">{demoMatch.teamB?.shortName}</span>
                        </div>
                        <span className="font-semibold text-kb-muted">
                          {inn2 ? `${inn2.runs}/${inn2.wickets} (${inn2.overs})` : 'Yet to bat'}
                        </span>
                      </div>
                      <p className="text-[11px] font-semibold text-kb-accent">{demoMatch.statusText}</p>
                    </>
                  ) : (
                    <p className="text-xs text-kb-muted">Connecting to live match...</p>
                  )}
                </div>

                {/* Preview 2: Second Match Preview */}
                <div className="kb-card p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-kb-muted">
                      {secondPreview?.competition || 'Sample World Series 2026'}
                    </span>
                    <span className="rounded-full border border-kb-border bg-kb-secondary px-2 py-0.5 text-[10px] font-bold uppercase text-kb-text">
                      {secondPreview?.status || 'Upcoming'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <TeamFlag code={secondPreview?.teamA || 'IND'} size="sm" />
                      <span className="font-bold text-kb-text">
                        {(secondPreview?.teamA || 'IND').toUpperCase()}
                      </span>
                    </div>
                    <span className="text-kb-muted">{secondPreview?.format || 'T20'}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <TeamFlag code={secondPreview?.teamB || 'AUS'} size="sm" />
                      <span className="font-bold text-kb-text">
                        {(secondPreview?.teamB || 'AUS').toUpperCase()}
                      </span>
                    </div>
                    <span className="text-[11px] text-kb-muted">
                      {secondPreview?.date ? new Date(secondPreview.date).toLocaleDateString() : 'Scheduled'}
                    </span>
                  </div>
                  <p className="text-[11px] font-medium text-kb-muted">
                    Sign in to view full match centre & predictions
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* About Krikbuzz */}
        <section id="about" className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <h2 className="mb-5 text-xl font-extrabold text-kb-text">What You Can Experience</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { title: 'Live Cricket & Ball-by-Ball', desc: 'Sub-second WebSocket updates with automatic replay on reconnect.' },
              { title: 'Match Analytics & Scorecards', desc: 'Full batting/bowling tables, partnerships, run-rate & worm charts.' },
              { title: 'AI-Powered Insights', desc: 'Per-ball commentary, match summaries & fact-grounded Ask the Match.' },
              { title: 'Over Predictions & Leaderboard', desc: 'Predict over run buckets, earn 10/3/0 points & compare with AI.' },
              { title: 'Squad Zone Fan Communities', desc: 'Create or join fan groups, chat live, react & vote in polls.' },
              { title: 'Teams, Players & Tournaments', desc: 'Explore fixtures, points tables, team & player comparisons.' },
            ].map((item) => (
              <div key={item.title} className="kb-card p-5">
                <h3 className="text-sm font-bold text-kb-primary">{item.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-kb-muted">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  // Sidebar matching wireframe
  const SidebarContent = (
    <div className="flex h-full flex-col bg-kb-card">
      <div className="flex items-center justify-between border-b border-kb-border px-4 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-kb-primary text-sm font-bold text-kb-primary-fg">
            {initials}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-kb-text">{user?.name || 'Fan'}</p>
            <p className="text-[11px] font-semibold uppercase text-kb-muted">{user?.role || 'fan'}</p>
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

      <div className="border-t border-kb-border p-4">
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

      {!sidebarCollapsed && (
        <aside className="hidden w-64 shrink-0 border-r border-kb-border bg-kb-card lg:block">
          <div className="sticky top-0 h-screen">{SidebarContent}</div>
        </aside>
      )}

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

      <div className="flex min-w-0 flex-1 flex-col">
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
              {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
            <button type="button" onClick={() => setActiveNav('home')} className="text-left">
              <KrikbuzzLogo />
            </button>
            <span
              className={`hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold sm:inline-flex ${
                wsStatus === 'connected'
                  ? 'border-kb-success/40 bg-kb-secondary text-kb-text'
                  : 'border-kb-border bg-kb-surface text-kb-muted'
              }`}
              aria-live="polite"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${wsStatus === 'connected' ? 'bg-kb-success' : 'bg-kb-accent'}`} />
              WS: {wsStatus}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {InstallPwaButton}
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
            <button type="button" onClick={logout} className="kb-btn-secondary px-3 py-1.5 text-xs">
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Log out</span>
            </button>
          </div>
        </header>

        {installFeedback && (
          <div className="border-b border-kb-border bg-kb-secondary px-4 py-2 text-center text-xs font-medium text-kb-text">
            {installFeedback}
          </div>
        )}

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-6xl flex-1 space-y-6 p-4 pb-24 focus:outline-none sm:p-6 lg:pb-12"
        >
          {matchError && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-kb-danger">
              <span>{matchError}</span>
              <button type="button" onClick={() => setRetryCount((c) => c + 1)} className="rounded-lg border border-kb-danger px-3 py-1 text-xs font-semibold">
                Retry
              </button>
            </div>
          )}

          {/* HOME PAGE with Top Cricket Banner */}
          {activeNav === 'home' && (
            <div className="space-y-6">
              {/* Top Cricket Banner */}
              <section
                className="relative overflow-hidden rounded-2xl border border-kb-border bg-cover bg-center p-6 sm:p-8"
                style={{
                  backgroundImage:
                    theme === 'dark'
                      ? 'linear-gradient(90deg, rgba(17,19,21,0.88), rgba(17,19,21,0.55)), url(/cricket-banner.jpg)'
                      : 'linear-gradient(90deg, rgba(22,75,53,0.90), rgba(22,75,53,0.55)), url(/cricket-banner.jpg)',
                }}
              >
                <div className="max-w-xl text-white">
                  <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                    Welcome back, {user?.name}
                  </p>
                  <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">
                    Krikbuzz Live Match Centre
                  </h1>
                  <p className="mt-1.5 text-xs sm:text-sm text-white/90">
                    Follow live ball-by-ball action, lock over predictions, and explore team & player analytics.
                  </p>
                </div>
              </section>

              <div className="grid gap-6 lg:grid-cols-12">
                <div className="space-y-4 lg:col-span-8">
                  <h2 className="text-lg font-extrabold text-kb-text">Live & Featured Matches</h2>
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
                        <div className="space-y-1.5">
                          <p className="text-xs text-kb-muted">{demoMatch.competition} · {demoMatch.venue}</p>
                          <p className="text-lg font-bold text-kb-text">{demoMatch.title}</p>
                          <div className="flex flex-wrap items-center gap-3 text-sm font-bold text-kb-primary">
                            <span className="inline-flex items-center gap-1.5">
                              <TeamFlag code={demoMatch.teamA?.shortName} size="sm" />
                              {demoMatch.teamA?.shortName} {inn1 ? `${inn1.runs}/${inn1.wickets} (${inn1.overs})` : '0/0'}
                            </span>
                            {inn2 && (
                              <span className="inline-flex items-center gap-1.5">
                                <TeamFlag code={demoMatch.teamB?.shortName} size="sm" />
                                {demoMatch.teamB?.shortName} {inn2.runs}/{inn2.wickets} ({inn2.overs})
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-kb-accent">{demoMatch.statusText}</p>
                        </div>
                        <button type="button" onClick={() => setActiveNav('live')} className="kb-btn-primary text-xs">
                          View Match →
                        </button>
                      </div>
                    </div>
                  ) : null}

                  <div className="grid gap-4 sm:grid-cols-3">
                    <button type="button" onClick={() => setActiveNav('predictions')} className="kb-card p-4 text-left transition hover:border-kb-primary">
                      <Sparkles className="h-5 w-5 text-kb-accent" aria-hidden="true" />
                      <p className="mt-2 text-sm font-bold text-kb-text">Predictions</p>
                      <p className="mt-0.5 text-xs text-kb-muted">AI vs Fan estimates & over predictions</p>
                    </button>
                    <button type="button" onClick={() => setActiveNav('squad')} className="kb-card p-4 text-left transition hover:border-kb-primary">
                      <Users className="h-5 w-5 text-kb-primary" aria-hidden="true" />
                      <p className="mt-2 text-sm font-bold text-kb-text">Squad Zone</p>
                      <p className="mt-0.5 text-xs text-kb-muted">Fan groups, chat, polls & leaderboard</p>
                    </button>
                    <button type="button" onClick={() => setActiveNav('discovery')} className="kb-card p-4 text-left transition hover:border-kb-primary">
                      <Compass className="h-5 w-5 text-kb-primary" aria-hidden="true" />
                      <p className="mt-2 text-sm font-bold text-kb-text">Match Centre</p>
                      <p className="mt-0.5 text-xs text-kb-muted">Fixtures, standings & player profiles</p>
                    </button>
                  </div>
                </div>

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
                          <li key={id} className="flex items-center justify-between rounded-xl border border-kb-border bg-kb-surface px-3 py-2">
                            <span className="font-semibold text-kb-text">{demoMatch?.title || id.toUpperCase()}</span>
                            <button type="button" onClick={() => setActiveNav('live')} className="font-semibold text-kb-primary hover:underline">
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

          {/* LIVE MATCH PAGE */}
          {activeNav === 'live' && (
            <LiveMatchCard
              match={demoMatch}
              balls={balls}
              scorecard={scorecard}
              summaries={summaries}
              insights={insights}
              isAdmin={user?.role === 'admin'}
              onSimulate={handleSimulate}
              simulating={simulating}
            />
          )}

          {/* PREDICTIONS PAGE */}
          {activeNav === 'predictions' && (
            <div className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-12">
                <div className="lg:col-span-7">
                  <InsightsPanel insights={insights} />
                </div>
                <div className="space-y-6 lg:col-span-5">
                  <section className="kb-card p-5 sm:p-6" aria-label="Average Fan Estimate and AI comparison">
                    <h3 className="text-base font-bold text-kb-text">Average Fan Estimate vs AI</h3>
                    {!predictionSummary || predictionSummary.participants === 0 ? (
                      <p className="mt-2 text-xs text-kb-muted">
                        No fan predictions submitted yet for this cycle. Submit a prediction below to calculate the live fan average.
                      </p>
                    ) : (
                      <div className="mt-3 space-y-3 text-xs">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="rounded-xl border border-kb-border bg-kb-surface p-3">
                            <span className="block text-kb-muted">Fan Avg (Next Over)</span>
                            <span className="text-xl font-extrabold text-kb-accent">
                              {predictionSummary.averageEstimate} runs
                            </span>
                            <span className="block text-[10px] text-kb-muted">
                              {predictionSummary.participants} participant{predictionSummary.participants === 1 ? '' : 's'}
                            </span>
                          </div>
                          <div className="rounded-xl border border-kb-border bg-kb-surface p-3">
                            <span className="block text-kb-muted">AI Estimate</span>
                            <span className="text-xl font-extrabold text-kb-primary">
                              {insights?.estimates?.nextOverRuns ?? '—'} runs
                            </span>
                            <span className="block text-[10px] text-kb-muted">
                              Diff:{' '}
                              {insights?.estimates?.nextOverRuns !== undefined && predictionSummary.averageEstimate !== null
                                ? Math.abs(insights.estimates.nextOverRuns - predictionSummary.averageEstimate).toFixed(1)
                                : '—'}
                            </span>
                          </div>
                        </div>
                        <p className="text-[11px] text-kb-muted">{predictionSummary.label}</p>
                      </div>
                    )}
                  </section>
                  <LeaderboardCard rows={leaderboard} currentUserId={user?.id} />
                </div>
              </div>
              <PredictionsPanel match={demoMatch} user={user} history={predictions} onSubmit={handlePredict} />
            </div>
          )}

          {/* SQUAD ZONE PAGE */}
          {activeNav === 'squad' && (
            <div className="space-y-6">
              <SquadGroupsPanel user={user} />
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
                  <PollsPanel polls={polls} user={user} onVote={handleVotePoll} onCreate={handleCreatePoll} />
                </div>
                <div className="lg:col-span-3">
                  <LeaderboardCard rows={leaderboard} currentUserId={user?.id} />
                </div>
              </div>
            </div>
          )}

          {/* MATCH CENTRE & DISCOVERY */}
          {activeNav === 'discovery' && (
            <DiscoveryPanel user={user} onFollowingChange={refreshFollowing} />
          )}

          {/* PROFILE + DEDICATED FOLLOWING SECTION */}
          {activeNav === 'profile' && (
            <div className="space-y-6">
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

              <section className="kb-card p-6 space-y-4" aria-label="Following teams and players">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-kb-text">Following</h3>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setFollowTab('teams')}
                      className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                        followTab === 'teams'
                          ? 'bg-kb-primary text-kb-primary-fg'
                          : 'border border-kb-border bg-kb-surface text-kb-muted'
                      }`}
                    >
                      Following Teams ({following.teams.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFollowTab('players')}
                      className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                        followTab === 'players'
                          ? 'bg-kb-primary text-kb-primary-fg'
                          : 'border border-kb-border bg-kb-surface text-kb-muted'
                      }`}
                    >
                      Following Players ({following.players.length})
                    </button>
                  </div>
                </div>

                {followTab === 'teams' && (
                  following.teams.length === 0 ? (
                    <div className="rounded-xl border border-kb-border bg-kb-surface p-4 text-xs text-kb-muted">
                      You are not following any teams yet.{' '}
                      <button type="button" onClick={() => setActiveNav('discovery')} className="font-semibold text-kb-primary underline">
                        Explore Teams & Players
                      </button>
                    </div>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {following.teams.map((t) => (
                        <div key={t.id} className="flex items-center justify-between rounded-xl border border-kb-border bg-kb-surface p-3 text-xs">
                          <div className="flex items-center gap-2.5">
                            <TeamFlag code={t.shortName} name={t.name} size="sm" />
                            <div>
                              <p className="font-bold text-kb-text">{t.name}</p>
                              <p className="text-kb-muted">{t.followerCount} followers</p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => api.unfollow('team', t.slug || t.id).then(refreshFollowing)}
                            className="kb-btn-secondary px-2.5 py-1 text-[11px]"
                          >
                            Unfollow
                          </button>
                        </div>
                      ))}
                    </div>
                  )
                )}

                {followTab === 'players' && (
                  following.players.length === 0 ? (
                    <div className="rounded-xl border border-kb-border bg-kb-surface p-4 text-xs text-kb-muted">
                      You are not following any players yet.{' '}
                      <button type="button" onClick={() => setActiveNav('discovery')} className="font-semibold text-kb-primary underline">
                        Explore Teams & Players
                      </button>
                    </div>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {following.players.map((p) => (
                        <div key={p.id} className="flex items-center justify-between rounded-xl border border-kb-border bg-kb-surface p-3 text-xs">
                          <div>
                            <p className="font-bold text-kb-text">{p.name}</p>
                            <p className="text-kb-muted uppercase">{p.role} · {p.teamId}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => api.unfollow('player', p.slug || p.id).then(refreshFollowing)}
                            className="kb-btn-secondary px-2.5 py-1 text-[11px]"
                          >
                            Unfollow
                          </button>
                        </div>
                      ))}
                    </div>
                  )
                )}
              </section>
            </div>
          )}

          {/* ADMIN DASHBOARD */}
          {activeNav === 'admin' && user?.role === 'admin' && (
            <AdminDashboard
              demoMatch={demoMatch}
              polls={polls}
              user={user}
              onSimulate={handleSimulate}
              simulating={simulating}
              onCreatePoll={handleCreatePoll}
              onVotePoll={handleVotePoll}
              onLogout={logout}
            />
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

      {/* Global Persistent Floating AI Match Ask Button */}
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
