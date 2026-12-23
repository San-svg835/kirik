# Krikbuzz Live

Mobile-first live cricket platform featuring realtime WebSocket ball-by-ball scores, fan over predictions & leaderboard, moderated chat, per-ball AI commentary, and fact-grounded **Ask the Match**.

## Tech Stack
- **Frontend**: React 18, Vite 6, Tailwind CSS (midnight-indigo & electric-violet dark theme)
- **Backend**: Node.js (ESM), Express, native WebSockets (`ws`)
- **Database**: MongoDB Atlas (Mongoose)
- **AI**: Provider-agnostic interface (`AI_PROVIDER=gemini|groq|openrouter`) with deterministic fallbacks

## Quick Start (Local)

1. **Install dependencies**
   ```bash
   npm run install:all
   ```

2. **Configure environment**
   Copy `.env.example` to `.env` and fill in your secrets (never commit `.env`):
   - `MONGODB_URI` — MongoDB Atlas connection string
   - `JWT_SECRET` — long random string
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` — for seeding the admin account
   - `GEMINI_API_KEY` (optional) — or set `AI_PROVIDER=groq` / `openrouter` with the matching key

3. **Seed the admin account**
   ```bash
   npm run seed:admin
   ```

4. **Run server and client**
   ```bash
   # Terminal 1 (API + WS on http://localhost:5000 & ws://localhost:5000/ws)
   npm run dev:server

   # Terminal 2 (Vite dev server on http://localhost:5173)
   npm run dev:client
   ```

## Testing & Verification

```bash
# Run unit, integration, WS replay, and Section 4 contract tests
npm test --prefix server

# Run 50-client WebSocket delivery/order/replay load test
npm run load-test --prefix server

# Run against a deployed server
node server/src/scripts/loadTestWs.js --clients 50 --match demo --url wss://<your-api-host>/ws

# Build frontend for production
npm run build --prefix client
```

To run tests against a real MongoDB database instead of in-memory stubs, pass `MONGODB_TEST_URI`:
```bash
MONGODB_TEST_URI="mongodb+srv://..." npm test --prefix server
```

## Documentation
- Full API & WebSocket contract: [docs/API.md](./docs/API.md)

## Deployment Guide (HTTPS + WSS)

### 1. Database — MongoDB Atlas
1. Create a free M0 cluster in MongoDB Atlas.
2. Create a database user and copy the `mongodb+srv://...` URI.
3. Under **Network Access**, allow your backend host's IP (or `0.0.0.0/0` for PaaS platforms with dynamic IPs).

### 2. Backend (Node + WebSockets) — Render / Railway / Fly.io
1. Deploy the `server/` directory as a **Web Service** (these hosts terminate TLS automatically, providing both **HTTPS** and **WSS** on the same domain).
2. Build command: `npm install`
3. Start command: `npm start`
4. Set environment variables:
   - `NODE_ENV=production`
   - `PORT=5000` (or let the platform inject `PORT`)
   - `MONGODB_URI=<your-atlas-uri>`
   - `JWT_SECRET=<strong-random-secret>`
   - `CLIENT_ORIGIN=https://<your-frontend-domain>`
   - `SIMULATOR_ENABLED=true`
   - `AI_PROVIDER=gemini` (and `GEMINI_API_KEY=<key>` if using AI)
5. Run `npm run seed:admin` once via the host shell (with `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` set).
6. Verify:
   - `GET https://<your-api-host>/api/health` returns `{ "status": "ok" }`
   - `node server/src/scripts/loadTestWs.js --clients 50 --match demo --url wss://<your-api-host>/ws`

### 3. Frontend (React + Vite) — Vercel / Netlify
1. Import the repo and set **Root Directory** to `client`.
2. Build command: `npm run build`, Output directory: `dist`.
3. Set environment variables:
   - `VITE_API_URL=https://<your-api-host>`
   - `VITE_WS_URL=wss://<your-api-host>/ws`
4. Deploy and update `CLIENT_ORIGIN` on the backend to match the deployed HTTPS frontend URL.

## Build Phases Status
- [x] **Phase 1**: Project setup, health check & authentication
- [x] **Phase 2**: Data models, simulator & scoreboard
- [x] **Phase 3**: Native WebSocket (`ws`), replay buffering & 50-client test
- [x] **Phase 4**: Predictions, locking, unique DB index, 10/3/0 scoring & leaderboard
- [x] **Phase 5**: Chat room, 5/10s rate limit (`429`) & moderation (`422`)
- [x] **Phase 6**: Per-ball commentary (`seq`-linked) & fact-grounded Ask the Match
- [x] **Phase 7**: Accessibility/UI polish, contract tests, README, API docs & deploy guide
- [x] **Phase 8**: Redis pub/sub scaling & 3-highlight innings summaries
- [x] **Phase 9**: Live polls & chat extras (replies, reactions, presence, pinned announcements)
- [x] **Phase 10**: Scorecards & analytics (batting/bowling, partnerships, FoW, charts, location guards)
- [x] **Phase 11**: Discovery filters, calendar, tournament centre, teams, players & H2H sample data
- [x] **Phase 12**: Match preview/review, labelled heuristic estimates & DLS verified-table guard
- [x] **Phase 13 (bonus)**: Wicket push notifications, installable PWA with offline scorecard, voice Ask the Match
- [ ] **Final Deployment**: Pending UI updates
