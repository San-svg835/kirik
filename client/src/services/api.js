const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const TOKEN_KEY = 'krikbuzz_token';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export async function apiRequest(path, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const err = new Error(data.error || `Request failed (${response.status})`);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}

export const api = {
  health: () => apiRequest('/api/health'),
  signup: (payload) =>
    apiRequest('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload) =>
    apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () =>
    apiRequest('/api/auth/logout', {
      method: 'POST',
    }),
  me: () => apiRequest('/api/auth/me'),
  matches: () => apiRequest('/api/matches'),
  match: (id) => apiRequest(`/api/matches/${encodeURIComponent(id)}`),
  matchBalls: (id, since = 0) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/balls?since=${encodeURIComponent(since)}`),
  scorecard: (id) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/scorecard`),
  directoryMatches: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return apiRequest(`/api/directory/matches${qs ? `?${qs}` : ''}`);
  },
  directoryTournaments: () => apiRequest('/api/directory/tournaments'),
  directoryTeams: (q = '') => apiRequest(`/api/directory/teams${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  directoryTeam: (id) => apiRequest(`/api/directory/teams/${encodeURIComponent(id)}`),
  directoryPlayers: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return apiRequest(`/api/directory/players${qs ? `?${qs}` : ''}`);
  },
  directoryPlayer: (id) => apiRequest(`/api/directory/players/${encodeURIComponent(id)}`),
  follow: (targetType, targetId) =>
    apiRequest('/api/directory/follow', { method: 'POST', body: JSON.stringify({ targetType, targetId }) }),
  unfollow: (targetType, targetId) =>
    apiRequest('/api/directory/unfollow', { method: 'POST', body: JSON.stringify({ targetType, targetId }) }),
  following: () => apiRequest('/api/directory/following'),
  directoryCompare: (type, a, b) =>
    apiRequest(`/api/directory/compare?type=${encodeURIComponent(type)}&a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`),
  simulate: (id, payload = 'step') =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/simulate`, {
      method: 'POST',
      body: JSON.stringify(typeof payload === 'string' ? { action: payload } : payload),
    }),
  predict: (id, payload) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/predictions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  myPredictions: (id) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/predictions`),
  predictionSummary: (id) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/predictions/summary`),
  leaderboard: (id) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/leaderboard`),
  chatHistory: (id) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/chat`),
  sendChat: (id, text, extras = {}) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text, ...extras }),
    }),
  reactChat: (id, msgId, emoji) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/chat/${encodeURIComponent(msgId)}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }),
  pinChat: (id, msgId, isPinned) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/chat/${encodeURIComponent(msgId)}/pin`, {
      method: 'PATCH',
      body: JSON.stringify({ isPinned }),
    }),
  polls: (id) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/polls`),
  createPoll: (id, payload) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/polls`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  votePoll: (id, pollId, optionId) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/polls/${encodeURIComponent(pollId)}/vote`, {
      method: 'POST',
      body: JSON.stringify({ optionId }),
    }),
  askMatch: (id, question, history = []) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/ask`, {
      method: 'POST',
      body: JSON.stringify({
        question,
        ...(history.length > 0 ? { history } : {}),
      }),
    }),
  summaries: (id) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/summaries`),
  insights: (id) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/insights`),
  // Groups (Squad Zone)
  groups: (q = '') =>
    apiRequest(`/api/groups${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  createGroup: (payload) =>
    apiRequest('/api/groups', { method: 'POST', body: JSON.stringify(payload) }),
  updateGroup: (id, payload) =>
    apiRequest(`/api/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  joinGroup: (id) =>
    apiRequest(`/api/groups/${encodeURIComponent(id)}/join`, { method: 'POST' }),
  leaveGroup: (id) =>
    apiRequest(`/api/groups/${encodeURIComponent(id)}/leave`, { method: 'POST' }),
  removeGroupMember: (id, userId) =>
    apiRequest(`/api/groups/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
  groupMessages: (id) =>
    apiRequest(`/api/groups/${encodeURIComponent(id)}/messages`),
  sendGroupMessage: (id, text) =>
    apiRequest(`/api/groups/${encodeURIComponent(id)}/messages`, { method: 'POST', body: JSON.stringify({ text }) }),
  // Admin Dashboard
  adminOverview: () => apiRequest('/api/admin/overview'),
  adminCreateMatch: (payload) => apiRequest('/api/admin/matches', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateMatch: (id, payload) => apiRequest(`/api/admin/matches/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminDeleteMatch: (id) => apiRequest(`/api/admin/matches/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminDls: (payload) => apiRequest('/api/admin/dls', { method: 'POST', body: JSON.stringify(payload) }),
  adminTeams: () => apiRequest('/api/admin/teams'),
  adminCreateTeam: (payload) => apiRequest('/api/admin/teams', { method: 'POST', body: JSON.stringify(payload) }),
  adminDeleteTeam: (id) => apiRequest(`/api/admin/teams/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminPlayers: () => apiRequest('/api/admin/players'),
  adminCreatePlayer: (payload) => apiRequest('/api/admin/players', { method: 'POST', body: JSON.stringify(payload) }),
  adminDeletePlayer: (id) => apiRequest(`/api/admin/players/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminTournaments: () => apiRequest('/api/admin/tournaments'),
  adminCreateTournament: (payload) => apiRequest('/api/admin/tournaments', { method: 'POST', body: JSON.stringify(payload) }),
  adminDeleteTournament: (id) => apiRequest(`/api/admin/tournaments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminUsers: (q = '') => apiRequest(`/api/admin/users${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  adminSetUserRole: (id, role) =>
    apiRequest(`/api/admin/users/${encodeURIComponent(id)}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  adminSetUserStatus: (id, status) =>
    apiRequest(`/api/admin/users/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  adminWarnUser: (id) =>
    apiRequest(`/api/admin/users/${encodeURIComponent(id)}/warn`, { method: 'POST' }),
  adminChat: () => apiRequest('/api/admin/chat'),
  adminDeleteChat: (id) =>
    apiRequest(`/api/admin/chat/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminClosePoll: (id) =>
    apiRequest(`/api/admin/polls/${encodeURIComponent(id)}/close`, { method: 'PATCH' }),
  adminDeletePoll: (id) =>
    apiRequest(`/api/admin/polls/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminReports: () => apiRequest('/api/admin/reports'),
  adminSettings: () => apiRequest('/api/admin/settings'),
  adminUpdateSettings: (payload) => apiRequest('/api/admin/settings', { method: 'PATCH', body: JSON.stringify(payload) }),
  adminAiStatus: () => apiRequest('/api/admin/ai-status'),
  adminLogs: () => apiRequest('/api/admin/logs'),
};
