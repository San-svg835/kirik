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
  directoryTeams: () => apiRequest('/api/directory/teams'),
  directoryPlayers: () => apiRequest('/api/directory/players'),
  directoryCompare: (type, a, b) =>
    apiRequest(`/api/directory/compare?type=${encodeURIComponent(type)}&a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`),
  simulate: (id, action = 'step') =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/simulate`, {
      method: 'POST',
      body: JSON.stringify({ action }),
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
  askMatch: (id, question) =>
    apiRequest(`/api/matches/${encodeURIComponent(id)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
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
  adminUsers: () => apiRequest('/api/admin/users'),
  adminSetUserRole: (id, role) =>
    apiRequest(`/api/admin/users/${encodeURIComponent(id)}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  adminChat: () => apiRequest('/api/admin/chat'),
  adminDeleteChat: (id) =>
    apiRequest(`/api/admin/chat/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  adminClosePoll: (id) =>
    apiRequest(`/api/admin/polls/${encodeURIComponent(id)}/close`, { method: 'PATCH' }),
  adminAiStatus: () => apiRequest('/api/admin/ai-status'),
  adminLogs: () => apiRequest('/api/admin/logs'),
};
