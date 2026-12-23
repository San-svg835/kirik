# Krikbuzz Live — API & WebSocket Documentation

Base URL (local): `http://localhost:5000`
Authentication: `Authorization: Bearer <token>` (JWT issued by signup/login).

---

## HTTP Endpoints (Core Contract)

### Health
- **`GET /api/health`**
  - Response `200`: `{ "status": "ok" }`

### Authentication
- **`POST /api/auth/signup`**
  - Body: `{ "email": "fan@example.com", "password": "Password123!", "name": "Fan Name" }`
  - Always creates a `fan` user (any client-supplied `role` is ignored).
  - Response `201`: `{ "token": "<jwt>", "user": { "id", "name", "email", "role", "avatarUrl", "createdAt" } }`
  - Errors: `400` invalid input, `409` duplicate email.
- **`POST /api/auth/login`**
  - Body: `{ "email": "...", "password": "..." }`
  - Response `200`: `{ "token": "<jwt>", "user": { ... } }`
  - Errors: `401` invalid credentials.
- **`POST /api/auth/logout`** *(Bearer token required)*
  - Increments server-side `tokenVersion`, immediately invalidating the current JWT.
  - Response `200`: `{ "message": "Logged out successfully" }`
- **`GET /api/auth/me`** *(Bearer token required)*
  - Response `200`: `{ "user": { ... } }`

### Matches & Simulator
- **`GET /api/matches`**
  - Response `200`: `{ "matches": [ ... ] }` (always includes `demo`).
- **`GET /api/matches/:id`**
  - Response `200`: `{ "match": { ... } }`
- **`GET /api/matches/:id/balls?since=<seq>`**
  - Returns every delivery with `seq > since`, sorted ascending by `seq`.
  - Response `200`: `{ "balls": [ ... ] }`
- **`POST /api/matches/:id/simulate`** *(Bearer token required, `admin` role only)*
  - Body (optional): `{ "action": "step" | "start" | "stop" }` (defaults to `"step"`).
  - Returns `401` if unauthenticated, `403` if `fan`.
  - Response `200`: `{ "status": "stepped" | "started" | "stopped", "ball"?: { ... }, "match": { ... } }`

### Predictions & Leaderboard
- **`POST /api/matches/:id/predictions`** *(Bearer token required)*
  - Body: `{ "innings": 1, "over": 0, "bucket": "0-5" | "6-10" | "11+" }`
  - Enforces **one prediction per fan, match, cycle, innings, and over** via unique MongoDB index.
  - Locks automatically when the target over has started.
  - Scoring on over completion: **10 pts** exact, **3 pts** adjacent, **0 pts** miss.
  - Response `201`: `{ "prediction": { ... } }`
  - Errors: `400` validation error, `409` duplicate or over already started.
- **`GET /api/matches/:id/predictions`** *(Bearer token required)*
  - Authenticated fan's prediction history for the match.
- **`GET /api/matches/:id/leaderboard`**
  - Response `200`: `{ "leaderboard": [ { "rank", "userId", "name", "points", "predictions", "exactHits", "adjacentHits" } ] }`

### Chat & Moderation
- **`GET /api/matches/:id/chat?limit=50`**
  - Response `200`: `{ "messages": [ ... ] }`
- **`POST /api/matches/:id/chat`** *(Bearer token required)*
  - Body: `{ "text": "Great shot!" }`
  - Rate limit: **5 messages per user per 10 seconds** (`HTTP 429`).
  - Moderation runs **before** saving or broadcasting (`HTTP 422` if blocked). Uses AI provider when configured; falls back to word filter if AI fails or is unavailable.
  - Response `201`: `{ "message": { ... } }`

### AI: Ask the Match & Innings Summaries
- **`POST /api/matches/:id/ask`**
  - Body: `{ "question": "What is the current score?" }`
  - Code calculates all facts from stored `Match` and `Ball` records. AI only phrases verified facts, with a programmatic guard rejecting any invented number. Unanswerable questions are refused.
  - Response `200`: `{ "answer": "..." }`
- **`GET /api/matches/:id/summaries`**
  - Returns stored innings summaries with 3 highlights (`G2`).
  - Response `200`: `{ "summaries": [ { "type": "innings_summary", "cycleId", "innings", "battingTeam", "runs", "wickets", "overs", "summary", "highlights": [ "...", "...", "..." ] } ] }`

---

## WebSocket Endpoint

- **`WS /ws?matchId=<id>&since=<seq>`** (use `wss://` in production over HTTPS)
  - On connect, replays all persisted deliveries with `seq > since` in strict ascending order.
  - Live events arriving during async replay are buffered, sorted by `seq`, deduplicated, and flushed before live streaming resumes.
  - Event types:
    - `{ "type": "ball", "matchId", "cycleId", "seq", "innings", "over", "ballInOver", "isLegal", "batter", "bowler", "runs", "runsOffBat", "extras", "isWicket", "wicket", "scoreboard", "statusText", "phase", "target" }`
    - `{ "type": "commentary", "matchId", "cycleId", "seq", "innings", "over", "ballInOver", "commentary", "source": "ai" | "template" }`
    - `{ "type": "chat", "id", "matchId", "userId", "userName", "text", "createdAt" }`
    - `{ "type": "leaderboard_update", "matchId", "innings", "over", "actualRuns", "bucket", "scoredCount" }`
