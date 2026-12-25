import { useEffect, useRef, useState } from 'react';
import {
  Bell,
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
import { MatchAskAssistant } from './components/MatchAskAssistant.jsx';
import { LiveMatchCard } from './components/LiveMatchCard.jsx';
import { PredictionsPanel } from './components/PredictionsPanel.jsx';
import { LeaderboardCard } from './components/LeaderboardCard.jsx';
import { ChatRoom } from './components/ChatRoom.jsx';
import { PollsPanel } from './components/PollsPanel.jsx';
import { DiscoveryPanel } from './components/DiscoveryPanel.jsx';
import { InsightsPanel } from './components/InsightsPanel.jsx';
import { SquadGroupsPanel } from './components/SquadGroupsPanel.jsx';
import { CompletedMatchDetails } from './components/CompletedMatchDetails.jsx';
import { AdminDashboard } from './components/AdminDashboard.jsx';
import { TeamFlag } from './components/TeamFlag.jsx';
import { KrikbuzzLogo } from './components/KrikbuzzLogo.jsx';
import { api } from './services/api.js';
import { createMatchSocket, readSequenceCursor } from './services/wsClient.js';
import { mergeChatMessages } from './services/chatMessages.js';
import { mergeRecentBallHistory } from './services/ballHistory.js';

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
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState(null);
  const [installFeedback, setInstallFeedback] = useState('');
  const scorecardRefreshTimerRef = useRef(null);

  const [health, setHealth] = useState({ state: 'loading', status: '' });
  const [liveMatches, setLiveMatches] = useState([]);
  const [selectedMatchId, setSelectedMatchId] = useState('demo');
  const [selectedCompletedMatch, setSelectedCompletedMatch] = useState(null);
  const [completedMatchReturnNav, setCompletedMatchReturnNav] = useState('discovery');
  const [demoMatch, setDemoMatch] = useState(null);
  const [matchLoading, setMatchLoading] = useState(true);
  const [balls, setBalls] = useState([]);
  const [matchError, setMatchError] = useState('');
  const [wsStatus, setWsStatus] = useState('connecting');

  const [predictions, setPredictions] = useState([]);
  const [predictionSummary, setPredictionSummary] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [chatMessagesByMatch, setChatMessagesByMatch] = useState({});
  const chatMessages =
    chatMessagesByMatch[String(selectedMatchId || 'demo').toLowerCase()] || [];
  const [chatSyncError, setChatSyncError] = useState('');
  const [summaries, setSummaries] = useState([]);
  const [polls, setPolls] = useState([]);
  const [scorecard, setScorecard] = useState(null);
  const [insights, setInsights] = useState(null);
  const [onlineCount, setOnlineCount] = useState(0);
  const [matchEventAlerts, setMatchEventAlerts] = useState(() => {
    try {
      const savedAlerts = localStorage.getItem('krikbuzz_match_event_alerts');
      return savedAlerts === null
        ? localStorage.getItem('krikbuzz_wicket_alerts') === 'true'
        : savedAlerts === 'true';
    } catch {
      return false;
    }
  });
  const [following, setFollowing] = useState({ teams: [], players: [] });
  const [followTab, setFollowTab] = useState('teams');
  const [retryCount, setRetryCount] = useState(0);
  const [pinnedIds, setPinnedIds] = useState(['demo']);
  const matchEventAlertsRef = useRef(matchEventAlerts);
  const lastProcessedBallSeqByMatchRef = useRef(new Map());
  const simActiveRef = useRef(true);
  const initialSeqThresholdRef = useRef(0);
  const activeNavRef = useRef(activeNav);

  function updateChatMessagesForMatch(matchId, updater) {
    const key = String(matchId || 'demo').toLowerCase();
    setChatMessagesByMatch((previous) => {
      const current = previous[key] || [];
      const next = typeof updater === 'function' ? updater(current) : updater;
      return { ...previous, [key]: next };
    });
  }

  useEffect(() => {
    matchEventAlertsRef.current = matchEventAlerts;
  }, [matchEventAlerts]);

  useEffect(() => {
    activeNavRef.current = activeNav;
  }, [activeNav]);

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

  // Close the mobile navigation drawer on Escape.
  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape') setDrawerOpen(false);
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

  // Load live matches list + stream selectedMatchId via native WebSocket (independent of alert settings)
  useEffect(() => {
    let active = true;
    let socket = null;
    setBalls([]);

    async function initRealtime() {
      const targetMatchId = selectedMatchId || 'demo';
      if (active) setMatchLoading(true);
      try {
        const listRes = await api.matches();
        const all = listRes.matches || [];
        const selected = all.find((m) => m.id === targetMatchId) || all[0] || null;
        if (!active) return;
        setLiveMatches(all);
        setDemoMatch(selected);
        initialSeqThresholdRef.current = selected?.currentSeq || 0;
        lastProcessedBallSeqByMatchRef.current.set(
          targetMatchId,
          initialSeqThresholdRef.current
        );
        simActiveRef.current = Boolean(selected?.simulatorEnabled && selected?.phase !== 'completed');
        setMatchError('');
      } catch (err) {
        if (active) setMatchError(err.message || 'Unable to load live match');
      } finally {
        if (active) setMatchLoading(false);
      }

      if (!active) return;
      socket = createMatchSocket({
        matchId: targetMatchId,
        initialSince:
          readSequenceCursor(targetMatchId) ??
          Math.max(0, initialSeqThresholdRef.current - 80),
        maxSequence: initialSeqThresholdRef.current,
        onReconnect: async () => {
          try {
            const history = await api.chatHistory(targetMatchId);
            if (active) {
              updateChatMessagesForMatch(targetMatchId, (current) =>
                mergeChatMessages(current, history.messages, targetMatchId)
              );
              setChatSyncError('');
            }
          } catch (err) {
            if (active) setChatSyncError(err.message || 'Unable to refresh chat history');
            throw err;
          }
        },
        onStatusChange: (status) => {
          if (active) setWsStatus(status);
        },
        onMessage: (msg) => {
          if (!active) return;
          if (msg.matchId && msg.matchId !== targetMatchId) return;
          if (msg.type === 'sim_status') {
            simActiveRef.current = Boolean(msg.simulatorEnabled && msg.phase !== 'completed');
            setLiveMatches((prev) =>
              prev.map((match) =>
                match.id === targetMatchId
                  ? {
                      ...match,
                      status: msg.status ?? match.status,
                      phase: msg.phase ?? match.phase,
                      statusText: msg.statusText ?? match.statusText,
                    }
                  : match
              )
            );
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
            updateChatMessagesForMatch(targetMatchId, (current) =>
              current.map((message) => (message.id === msg.id ? msg : message))
            );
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
            updateChatMessagesForMatch(targetMatchId, (current) =>
              mergeChatMessages(current, [msg], targetMatchId)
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
            const seq = Number(msg.seq);
            const lastProcessedSeq =
              lastProcessedBallSeqByMatchRef.current.get(targetMatchId) ||
              initialSeqThresholdRef.current;
            const isFreshLiveBall =
              seq > initialSeqThresholdRef.current &&
              seq > lastProcessedSeq &&
              simActiveRef.current &&
              msg.simulatorEnabled !== false;

            if (seq > lastProcessedSeq) {
              lastProcessedBallSeqByMatchRef.current.set(targetMatchId, seq);
            }
            setBalls((prev) =>
              prev.some((ball) => ball.seq === msg.seq) ? prev : [...prev, msg].slice(-80)
            );
            if (seq <= initialSeqThresholdRef.current) return true;

            if (isFreshLiveBall) {
              const events = [];
              const score = `${msg.scoreboard?.runs ?? 0}/${msg.scoreboard?.wickets ?? 0}`;
              if (msg.isWicket) {
                events.push({
                  title: 'WICKET!',
                  body: `${msg.bowler} dismisses ${msg.batter} (${msg.wicket?.kind || 'out'}) · ${score}`,
                });
              }
              if (msg.runsOffBat === 4) {
                events.push({
                  title: 'FOUR!',
                  body: `${msg.batter} hits a four · ${score}`,
                });
              }
              if (msg.runsOffBat === 6) {
                events.push({
                  title: 'SIX!',
                  body: `${msg.batter} hits a six · ${score}`,
                });
              }
              for (const milestone of msg.batterMilestones || []) {
                if (milestone === 50 || milestone === 100) {
                  events.push({
                    title: `${milestone}!`,
                    body: `${msg.batter} reaches ${milestone} runs · ${score}`,
                  });
                }
              }

              if (
                matchEventAlertsRef.current &&
                typeof window !== 'undefined' &&
                'Notification' in window &&
                Notification.permission === 'granted'
              ) {
                for (const event of events) {
                  setTimeout(() => {
                    try {
                      new Notification(`${event.title} (${targetMatchId.toUpperCase()})`, {
                        body: event.body,
                      });
                    } catch (err) {
                      console.error('Unable to show match event notification', err);
                    }
                  }, 0);
                }
              }
            }
            if (activeNavRef.current === 'live' && !scorecardRefreshTimerRef.current) {
              scorecardRefreshTimerRef.current = window.setTimeout(() => {
                scorecardRefreshTimerRef.current = null;
                api.scorecard(targetMatchId)
                  .then((res) => {
                    if (active) setScorecard(res.scorecard || null);
                  })
                  .catch((err) => {
                    if (active) setMatchError(err.message || 'Unable to refresh scorecard');
                  });
              }, 3000);
            }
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
                currentPlayers: msg.currentPlayers ?? prev.currentPlayers,
                scores: nextScores,
              };
            });
            return true;
          }
        },
      });
      api.matchBalls(
        targetMatchId,
        Math.max(0, initialSeqThresholdRef.current - 80)
      ).then((history) => {
        if (active) {
          setBalls((current) =>
            mergeRecentBallHistory(current, history.balls || [])
          );
        }
      }).catch((err) => {
        if (active) {
          setMatchError(err.message || 'Unable to load recent deliveries');
        }
      });
    }

    initRealtime();
    return () => {
      active = false;
      if (scorecardRefreshTimerRef.current) {
        window.clearTimeout(scorecardRefreshTimerRef.current);
        scorecardRefreshTimerRef.current = null;
      }
      socket?.close();
    };
  }, [selectedMatchId, retryCount]);

  // Load match-specific data when selectedMatchId or user changes
  useEffect(() => {
    let active = true;
    const mid = selectedMatchId || 'demo';
    setChatSyncError('');
    api.leaderboard(mid).then((res) => { if (active) setLeaderboard(res.leaderboard || []); }).catch(() => {});
    api.predictionSummary(mid).then((res) => { if (active) setPredictionSummary(res.summary || null); }).catch(() => {});
    api.chatHistory(mid).then((res) => {
      if (active) {
        updateChatMessagesForMatch(mid, (current) =>
          mergeChatMessages(current, res.messages, mid)
        );
      }
    }).catch((err) => {
      if (active) setChatSyncError(err.message || 'Unable to load chat history');
    });
    api.summaries(mid).then((res) => { if (active) setSummaries(res.summaries || []); }).catch(() => {});
    api.polls(mid).then((res) => { if (active) setPolls(res.polls || []); }).catch(() => {});
    api.scorecard(mid).then((res) => { if (active) setScorecard(res.scorecard || null); }).catch(() => {});
    api.insights(mid).then((res) => { if (active) setInsights(res || null); }).catch(() => {});

    if (user) {
      api.myPredictions(mid).then((res) => {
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
  }, [selectedMatchId, user]);

  async function refreshFollowing() {
    if (!user) return;
    try {
      const res = await api.following();
      setFollowing({ teams: res.teams || [], players: res.players || [] });
    } catch {
      // ignore
    }
  }

  async function toggleMatchEventAlerts() {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (matchEventAlerts) {
      setMatchEventAlerts(false);
      try {
        localStorage.setItem('krikbuzz_match_event_alerts', 'false');
        localStorage.setItem('krikbuzz_wicket_alerts', 'false');
      } catch {}
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setMatchEventAlerts(true);
      try {
        localStorage.setItem('krikbuzz_match_event_alerts', 'true');
        localStorage.setItem('krikbuzz_wicket_alerts', 'true');
      } catch {}
    }
  }

  async function handleAskMatch(question, matchId = 'demo', history = []) {
    return api.askMatch(matchId, question, history);
  }

  async function handleSendChat(text, extras = {}) {
    const res = await api.sendChat(selectedMatchId, text, extras);
    if (res.message) {
      updateChatMessagesForMatch(selectedMatchId, (current) =>
        mergeChatMessages(current, [res.message], selectedMatchId)
      );
    }
  }

  async function handleReactChat(msgId, emoji) {
    const res = await api.reactChat(selectedMatchId, msgId, emoji);
    if (res.message) {
      updateChatMessagesForMatch(selectedMatchId, (current) =>
        current.map((message) => (message.id === res.message.id ? res.message : message))
      );
    }
  }

  async function handlePinChat(msgId, isPinned) {
    const res = await api.pinChat(selectedMatchId, msgId, isPinned);
    if (res.message) {
      updateChatMessagesForMatch(selectedMatchId, (current) =>
        current.map((message) => (message.id === res.message.id ? res.message : message))
      );
    }
  }

  async function handleCreatePoll(payload) {
    const res = await api.createPoll(selectedMatchId, payload);
    if (res.poll) {
      setPolls((prev) => (prev.some((p) => p.id === res.poll.id) ? prev : [res.poll, ...prev]));
    }
  }

  async function handleVotePoll(pollId, optionId) {
    const res = await api.votePoll(selectedMatchId, pollId, optionId);
    if (res.poll) {
      setPolls((prev) => prev.map((p) => (p.id === res.poll.id ? res.poll : p)));
    }
  }

  async function handlePredict(payload) {
    const res = await api.predict(selectedMatchId, payload);
    if (res.prediction) {
      setPredictions((prev) => [res.prediction, ...prev]);
      api.predictionSummary(selectedMatchId).then((s) => setPredictionSummary(s.summary || null)).catch(() => {});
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

  const currentlyLiveMatches = liveMatches.filter(
    (match) => match.status === 'live' && match.phase !== 'completed'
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

  // PUBLIC LANDING PAGE (Strict Auth Gate, global /app-bg.jpg background from body)
  if (!loading && !user) {
    const previewList = currentlyLiveMatches.slice(0, 2);
    return (
      <div className="min-h-screen text-kb-text">
        <header className="border-b border-kb-border bg-kb-card/95 backdrop-blur-sm">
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

        <section id="auth-section" className="border-b border-kb-border">
          <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:items-center lg:py-14">
            <div className="lg:col-span-5">
              <AuthCard onSuccess={(u) => setActiveNav(u?.role === 'admin' ? 'admin' : 'home')} />
            </div>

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

              {/* Exactly TWO Current Live Match Previews */}
              <div className="grid gap-4 sm:grid-cols-2">
                {previewList.length === 0 ? (
                  <div className="kb-card p-4 text-xs text-kb-muted sm:col-span-2">
                    Connecting to live matches...
                  </div>
                ) : (
                  previewList.map((m) => {
                    const mInn1 = m.scores?.find((s) => s.innings === 1);
                    const mInn2 = m.scores?.find((s) => s.innings === 2);
                    return (
                      <div key={m.id} className="kb-card space-y-3 p-4">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-kb-muted">{m.competition}</span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-kb-live px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                            LIVE
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <TeamFlag code={m.teamA?.shortName} name={m.teamA?.name} size="sm" />
                            <span className="font-bold text-kb-text">{m.teamA?.shortName}</span>
                          </div>
                          <span className="font-extrabold text-kb-text">
                            {m.status === 'upcoming'
                              ? 'Yet to start'
                              : mInn1
                                ? `${mInn1.runs}/${mInn1.wickets} (${mInn1.overs})`
                                : '0/0'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <TeamFlag code={m.teamB?.shortName} name={m.teamB?.name} size="sm" />
                            <span className="font-bold text-kb-text">{m.teamB?.shortName}</span>
                          </div>
                          <span className="font-semibold text-kb-muted">
                            {m.status === 'upcoming'
                              ? 'Yet to start'
                              : mInn2
                                ? `${mInn2.runs}/${mInn2.wickets} (${mInn2.overs})`
                                : 'Yet to bat'}
                          </span>
                        </div>
                        <p className="text-[11px] font-semibold text-kb-accent">{m.statusText}</p>
                      </div>
                    );
                  })
                )}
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
          const badge = item.id === 'live' && currentlyLiveMatches.length === 0 ? '' : item.badge;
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
              {badge && (
                <span className="rounded-md bg-kb-live px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                  {badge}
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
    <div className="flex min-h-screen text-kb-text">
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
              onClick={toggleMatchEventAlerts}
              aria-label={matchEventAlerts ? 'Disable match event notifications' : 'Enable match event notifications'}
              title={matchEventAlerts ? 'Match event alerts ON' : 'Enable match event alerts'}
              className={`rounded-xl border p-2 transition ${
                matchEventAlerts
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

          {/* HOME PAGE */}
          {activeNav === 'home' && (
            <div className="space-y-6">
              <section className="kb-card relative overflow-hidden p-6 sm:p-8">
                <div className="relative z-10 max-w-xl lg:max-w-[50%]">
                  <p className="text-xs font-bold uppercase tracking-wider text-kb-accent">
                    Welcome back, {user?.name}
                  </p>
                  <h1 className="mt-1 text-2xl font-extrabold text-kb-text sm:text-3xl">
                    Krikbuzz Live Match Centre
                  </h1>
                  <p className="mt-1.5 text-xs sm:text-sm text-kb-muted">
                    Follow simultaneous live ball-by-ball action, lock over predictions, and explore team &amp; player analytics.
                  </p>
                </div>
                <img
                  src={theme === 'dark' ? '/welcome-dark-batter.png' : '/welcome-stadium-floodlights.png'}
                  alt=""
                  aria-hidden="true"
                  width={theme === 'dark' ? '1391' : '2156'}
                  height={theme === 'dark' ? '704' : '729'}
                  className="pointer-events-none relative z-0 mt-4 h-auto max-h-32 w-full object-contain object-right opacity-80 sm:max-h-40 lg:absolute lg:-right-8 lg:top-0 lg:mt-0 lg:h-full lg:w-1/2 lg:max-h-none"
                />
              </section>

              <div className="grid gap-6 lg:grid-cols-12">
                <div className="space-y-4 lg:col-span-8">
                  <h2 className="text-lg font-extrabold text-kb-text">Featured Matches</h2>
                  {matchLoading ? (
                    <div className="kb-card animate-pulse space-y-3 p-6" aria-busy="true">
                      <div className="h-5 w-40 rounded bg-kb-surface" />
                      <div className="h-20 rounded-xl bg-kb-surface" />
                    </div>
                  ) : liveMatches.length > 0 ? (
                    <div className="space-y-4">
                      {liveMatches.map((m) => {
                        const mInn1 = m.scores?.find((score) => score.innings === 1);
                        const mInn2 = m.scores?.find((score) => score.innings === 2);
                        return (
                          <div key={m.id} className="kb-card p-5 space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase text-white ${m.status === 'completed' ? 'bg-kb-success' : m.status === 'upcoming' ? 'bg-kb-accent' : 'bg-kb-live'}`}>
                                {m.status || 'LIVE'}
                              </span>
                              <button
                                type="button"
                                onClick={() => togglePinMatch(m.id)}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                                  pinnedIds.includes(m.id)
                                    ? 'border-kb-accent bg-kb-accent text-kb-accent-fg'
                                    : 'border-kb-border bg-kb-surface text-kb-muted'
                                }`}
                              >
                                <Pin className="h-3 w-3" aria-hidden="true" />
                                {pinnedIds.includes(m.id) ? 'Pinned' : 'Pin Match'}
                              </button>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-4">
                              <div className="space-y-1.5">
                                <p className="text-xs text-kb-muted">{m.competition} · {m.venue}</p>
                                <p className="text-lg font-bold text-kb-text">{m.title}</p>
                                <div className="flex flex-wrap items-center gap-3 text-sm font-bold text-kb-primary">
                                  <span className="inline-flex items-center gap-1.5">
                                    <TeamFlag code={m.teamA?.shortName} size="sm" />
                                    {m.teamA?.shortName}{' '}
                                    {m.status === 'upcoming'
                                      ? 'Yet to start'
                                      : mInn1
                                        ? `${mInn1.runs}/${mInn1.wickets} (${mInn1.overs})`
                                        : '0/0'}
                                  </span>
                                  {(mInn2 || m.status === 'upcoming') && (
                                    <span className="inline-flex items-center gap-1.5">
                                      <TeamFlag code={m.teamB?.shortName} size="sm" />
                                      {m.teamB?.shortName}{' '}
                                      {m.status === 'upcoming'
                                        ? 'Yet to start'
                                        : `${mInn2.runs}/${mInn2.wickets} (${mInn2.overs})`}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs font-semibold text-kb-accent">
                                  {m.status === 'upcoming' ? m.statusText || 'Yet to start' : m.statusText}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  if (m.status === 'completed') {
                                    setSelectedCompletedMatch(m);
                                    setCompletedMatchReturnNav('home');
                                    setActiveNav('completed-match');
                                  } else if (m.status === 'upcoming') {
                                    setActiveNav('discovery');
                                  } else {
                                    setSelectedMatchId(m.id);
                                    setActiveNav('live');
                                  }
                                }}
                                className="kb-btn-primary text-xs"
                              >
                                {m.status === 'completed'
                                  ? 'View Scorecard →'
                                  : m.status === 'upcoming'
                                    ? 'View Fixture →'
                                    : 'View Match →'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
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

          {/* LIVE MATCH PAGE with Independent Match Switcher */}
          {activeNav === 'live' && (
            <div className="space-y-4">
              {currentlyLiveMatches.length > 1 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-kb-muted">Switch Live Match:</span>
                  {currentlyLiveMatches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedMatchId(m.id)}
                      className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                        selectedMatchId === m.id
                          ? 'bg-kb-primary text-kb-primary-fg'
                          : 'border border-kb-border bg-kb-card text-kb-text hover:border-kb-primary'
                      }`}
                    >
                      {m.teamA?.shortName} vs {m.teamB?.shortName}
                    </button>
                  ))}
                </div>
              )}
              {demoMatch?.status === 'live' && demoMatch?.phase !== 'completed' ? (
                <LiveMatchCard
                  match={demoMatch}
                  balls={balls}
                  scorecard={scorecard}
                  summaries={summaries}
                  insights={insights}
                />
              ) : (
                <div className="kb-card p-6 text-center">
                  <p className="font-semibold text-kb-text">No live match selected.</p>
                  <p className="mt-1 text-xs text-kb-muted">
                    Upcoming fixtures are listed in Match Centre and are not shown as live.
                  </p>
                  <button type="button" onClick={() => setActiveNav('discovery')} className="kb-btn-secondary mt-4 text-xs">
                    View Fixtures
                  </button>
                </div>
              )}
            </div>
          )}

          {activeNav === 'completed-match' && selectedCompletedMatch && (
            <CompletedMatchDetails
              matchId={selectedCompletedMatch.id}
              matchMeta={selectedCompletedMatch}
              onBack={() => setActiveNav(completedMatchReturnNav)}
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
                    syncError={chatSyncError}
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
            <DiscoveryPanel
              user={user}
              onFollowingChange={refreshFollowing}
              onOpenCompletedMatch={(match) => {
                setSelectedCompletedMatch(match);
                setCompletedMatchReturnNav('discovery');
                setActiveNav('completed-match');
              }}
            />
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

          {/* ADMIN DASHBOARD (No simulation controls) */}
          {activeNav === 'admin' && user?.role === 'admin' && (
            <AdminDashboard
              polls={polls}
              user={user}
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

      <MatchAskAssistant matchId={demoMatch?.id || 'demo'} onAsk={handleAskMatch} />
    </div>
  );
}
