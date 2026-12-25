# Krikbuzz Live — Project Audit Checklist

**Audit date:** 2026-12-25  
**Audited revision:** `264e9c3` (`Keep AI Match Ask visible and match-grounded`)  
**Scope source:** The challenge rubric and feature scope in the user-provided audit request. The repository contains `README.md` and `docs/API.md`, but no separate original challenge statement.

## Audit method and status definitions

- **DONE** — Implemented and verified by code inspection or successful tests.
- **[~] PARTIAL** — Present, but incomplete, limited, or missing sufficient verification.
- **MISSING** — Not implemented.
- **[?] NOT VERIFIED** — The repository or available runtime does not establish whether it works.

This is a code, test, documentation, and limited local-runtime audit—not an external evaluator result or production certification. The audit made no source-code changes. The worktree already contained an uncommitted change in `client/src/App.jsx` from the preceding home-score task; it was left untouched. This report is the only file created for this audit.

## Part 1 — Executive Summary

### Architecture discovered

- **Frontend:** React 18, Vite, Tailwind CSS; responsive application and public landing page under `client/src/`.
- **Backend:** Node.js ES modules and Express under `server/src/`; REST API and native `ws` WebSocket server share the HTTP server.
- **Persistence:** MongoDB/Mongoose models for users, matches, balls, predictions, chat, polls, teams, players, tournaments, follows, and related data.
- **Realtime/scaling:** Per-match WebSocket rooms, replay from stored balls, and optional Redis pub/sub.
- **AI:** Provider adapter for Gemini, Groq, and OpenRouter; deterministic/template fallbacks are present for some features.

### Current implementation status

The repository has broad feature coverage and a substantial backend test suite. The tested local code is strongest in authentication, score calculations, predictions, API contracts, scorecards, and WebSocket replay. It is best described as a feature-rich **demo/reference application**, not a verified production live-cricket service: the visible “live” matches are simulator-generated, real MongoDB durability and production deployment were not verified, and the current Ask the Match build intentionally refuses general cricket questions.

### Main strengths

- All **61 backend tests passed**, including auth, scoring, prediction, chat, scorecard, contract, and WebSocket tests.
- The WebSocket suite includes a passing 50-client ordering/latency/replay test.
- Role assignment and admin route authorization are enforced server-side and covered by tests.
- Scorecards and summaries are derived from recorded deliveries; stored Player of the Match data is not fabricated when absent.
- Frontend production build succeeds.

### Critical weaknesses

1. The backend starts two simulator-created matches with `status: "live"` and `isDemo`/`isSampleData` flags. The home cards do not visibly surface those flags consistently; one simulated fixture can look like an official live match.
2. Persistent MongoDB behavior across an actual server restart was not tested. Most test evidence is from test fixtures/model stubs or in-memory test setup, not a real production database.
3. WebSocket replay and load behavior are tested, but an actual disconnect/reconnect lifecycle and complete replay payload parity are not established.
4. Current Ask the Match is match-grounded, not the requested general-knowledge conversational assistant. Its tests explicitly require general questions to be refused. A prior local provider diagnostic in this session also returned HTTP 404 for the configured Gemini default model; no real AI call was made during this audit.
5. The README says final deployment is pending. No CI workflow or client test runner was found, and `docs/API.md` omits many newer APIs.

### Evidence-based readiness estimate

The percentages below estimate implementation readiness against each component’s stated scope. They are **not marks awarded**. The total is a weighted estimate using the published component allocations, not an evaluator score.

## Part 2 — Official Marks Assessment

| Component | Maximum marks | Status | Estimated readiness |
|---|---:|---|---:|
| Authentication | 10 | DONE | 90% |
| Live feed | 12 | [~] PARTIAL | 75% |
| Realtime | 20 | [~] PARTIAL | 75% |
| Predictions | 15 | DONE | 95% |
| Fan chat | 10 | [~] PARTIAL | 82% |
| AI | 18 | [~] PARTIAL | 62% |
| Engineering | 15 | [~] PARTIAL | 72% |
| TOTAL | 100 | [~] PARTIAL | ~77% weighted readiness |

## Part 3 — Detailed Checklists

### M1. Authentication and Roles — 10 marks

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| Signup with name, email, password; input validation and duplicate rejection | DONE | `POST /api/auth/signup`; `server/src/routes/auth.js`; `server/src/models/User.js`; `server/tests/auth.test.js` passed signup and duplicate tests. Signup ignores client-supplied admin roles. | No known code gap in the inspected flow; real database persistence was not independently tested. |
| Secure password hashing | DONE | `server/src/routes/auth.js` uses `bcryptjs`; auth tests exercise account creation and login. | No separate production password-policy/security assessment was run. |
| Login, logout, bearer tokens, current-user lookup | DONE | `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`; `tokenVersion` invalidates logged-out tokens in `server/src/middleware/auth.js` and `User.js`. | No known functional gap from tests. |
| Fan and Admin roles; server-enforced permissions and protected routes | DONE | `requireAuth`/`requireAdmin` in `server/src/middleware/auth.js`; `/api/admin/*` is protected in `server/src/routes/admin.js`; `server/tests/auth.test.js` and `phase14.test.js` passed role tests. | No known code gap; continue to preserve server-side enforcement for any future route. |
| Authentication error handling | DONE | Route validation and `400`/`401`/`409` responses; global `server/src/middleware/errorHandler.js`; auth tests cover invalid/duplicate and logout behavior. | Generic `500` bodies intentionally hide server details; production logging/monitoring was not assessed. |
| Fan access to match viewing, predictions, chat, polls, and Ask the Match; admin-only actions | DONE | Public match/Ask reads and authenticated fan routes in `matches.js`, `predictions.js`, `chat.js`, `polls.js`; administrative routes require admin. Endpoint tests passed. | Verify access policy against product expectations before exposing any new endpoint. |

### M2. Live Feed and Data Model — 12 marks

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| Persist deliveries; increasing unique integer `seq` | DONE in code / PARTIAL in runtime proof | `server/src/models/Ball.js` has match/sequence indexing; `server/src/models/Match.js` stores sequence/cycle state; `server/src/services/simulator.js` records deliveries and advances sequence. Sequence tests passed. | Run a real-Mongo integration test and restart test to establish durability, not only test-fixture behavior. |
| Accurate runs, wickets, batter/bowler, extras, dismissal data | DONE | `server/src/services/scoring.js`, `Ball.js`, and `simulator.js`; `server/tests/scoring.test.js` passed run, wicket, extra, and delivery cases. | No known scoring-code gap identified by the inspected tests. |
| Legal-ball counting; wides and no-balls | DONE | `isLegalDelivery`, over progression, and scoring helpers in `server/src/services/scoring.js`; scoring tests passed legal/illegal delivery cases. | No known code gap. |
| Overs and run rate | DONE | Scoring helpers and scoreboard calculation in `scoring.js`/`simulator.js`; scoring tests passed. | Real-match import/data validation is outside the current simulator tests. |
| Ball-by-ball feed and “after sequence” retrieval | DONE | `GET /api/matches/:id/balls?since=<seq>` in `server/src/routes/matches.js` validates `since`, filters greater sequence values, and sorts ascending; `matches.test.js` passed. | No known route gap. |
| Match data survives refresh/server restart | [?] NOT VERIFIED | MongoDB-backed models and startup connection exist in `server/src/config/db.js` and `server/src/index.js`. | No production-like restart/durability test was run; `MONGODB_TEST_URI` was not supplied. |
| Live data is official and not simulated | [~] PARTIAL | `server/src/index.js` calls `ensureDemoMatch('demo')` and `ensureDemoMatch('demo-2')`; `simulator.js` sets `isDemo: true` and `isSampleData: true`. Local `GET /api/matches` returned both as `status: "live"`. | Connect a verified live-feed source or make simulator/sample labeling unmistakable in all live cards. |

### M3. Realtime WebSocket and Reconnection — 20 marks

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| `/ws?matchId=<id>&since=<seq>`; JSON deliveries with `type: "ball"`; replay and live delivery | DONE | `server/src/services/wsHub.js::createWsHub`; WS is attached at `/ws` in `server/src/index.js`; `server/tests/ws.test.js` and `contract.test.js` passed. | No known route gap for the documented contract. |
| Strict increasing order, buffering, duplicate handling, and live events after replay | DONE in tested cases | `wsHub.js` sorts/deduplicates replay and buffers live arrivals during async replay; WS tests passed strict-order/replay cases. Client high-water mark/deduplication is in `client/src/services/wsClient.js`. | Add a true reconnect lifecycle test that disconnects a client during active delivery. |
| Reconnect retrieves missed deliveries; out-of-order recovery | [~] PARTIAL | Client reconnects with last `seq` and exponential backoff; server replays persisted events. Existing tests exercise replay and ordering. | Existing tests do not establish no-loss behavior through a real disconnect/reconnect sequence or recovery from a sequence gap at the client. |
| 50 simultaneous clients; delivery within one second | DONE in test harness | The `WS 50-client test verifies delivery <1s, strict order, and reconnect replay` test passed in `server/tests/ws.test.js`. | Separate configured/deployed load-test command was not run; test harness is not a production load certification. |
| No lost fields on replay | [~] PARTIAL | `wsHub.js` formats replay from stored `Ball` documents. | Agent inspection found replay formatting omits some live fields, including `batterRuns`, milestones, and fields such as `statusText`/`phase`/`target` that are not stored on `Ball`; compare live and replay payloads. |
| AI work does not block scoring/broadcast | DONE in tested simulator path | Simulator emits a `ball` event separately from a later `commentary` event; `server/tests/ai.test.js` asserts ordering/linkage by `seq`. | Provider latency/failure under production load was not tested. |

### M4. Fan Predictions and Leaderboard — 15 marks

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| Buckets `0–5`, `6–10`, `11+`; validation; one prediction per fan/match/cycle/innings/over | DONE | `server/src/routes/predictions.js`, `server/src/models/Prediction.js`; route validation and unique database index. | No known code gap. |
| Lock when over starts; reject late submissions | DONE | `server/src/services/predictionEngine.js::isOverLocked`; API responds with conflict for duplicate/locked predictions; tests passed. | No known code gap. |
| 10 exact / 3 adjacent / 0 otherwise; history persisted; leaderboard updates | DONE | `scoreCompletedOver`, `calculatePredictionPoints`, leaderboard builder; `predictions.test.js` passed scoring, locking, duplicate, and route tests. | Production multi-instance event delivery was not separately stress-tested. |
| Leaderboard available to fans | DONE | `GET /api/matches/:id/leaderboard`; `client/src/components/LeaderboardCard.jsx`; route and contract tests passed. | Leaderboard is public by current route design; confirm this matches desired privacy policy. |

### M5. Fan-to-Fan Chat — 10 marks

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| Match room, persistence/history, realtime delivery | DONE in single-instance tested path | `server/src/routes/chat.js`, `ChatMessage.js`, `wsHub.js`; GET history and POST send; chat and contract tests passed. | On reconnect, WebSocket replays balls, not missed chat messages; client history refresh after reconnect was not established. |
| Maximum 5 messages per user per 10 seconds | [~] PARTIAL | `server/src/middleware/rateLimit.js`; `chat.test.js` passed the 5/10-second `429` case. | Limiter is process-local; the limit is not shared across multiple server instances/Redis. |
| AI moderation before saving/broadcasting; reject abusive messages with HTTP 422 | DONE in tested path | `server/src/services/moderation.js` called before persistence/broadcast in `chat.js`; abuse test passed `422` and checked no save/broadcast. | When AI is unavailable, moderation falls back to a word filter; that is not equivalent to full AI moderation. |
| Moderation does not block match scoring | DONE in simulator architecture | Chat moderation is in the chat request path; simulator ball processing is separate. Tests cover chat rejection and independent scoring paths. | No production contention/load test was run. |

### M6. AI Features — 18 marks

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| Short commentary grounded in the actual delivery; async and tied to correct `seq` | DONE in tested path | `server/src/services/commentary.js`, simulator event handling, `server/tests/ai.test.js`; event uses ball data and commentary is a distinct `seq`-linked event. Template fallback exists. | Live provider output was not tested in this audit. |
| Ask the Match interface and `{ "answer": "..." }` response | DONE | `client/src/components/AskMatchPanel.jsx`, `MatchAskAssistant.jsx`; `POST /api/matches/:id/ask` in `server/src/routes/ai.js`; contract tests passed. | Authenticated browser-level submission was not exercised. |
| Match questions use stored facts; exact score/run-rate calculations; do not invent unsupported statistics | DONE for current match-grounded scope | `server/src/services/askMatch.js::computeMatchFacts`, `buildAnswerPlan`, `verifyNoInventedNumbers`; fallback uses deterministic facts; `ai.test.js` passed fact/numeric/follow-up tests. | Expand source-data coverage if questions require facts absent from `Match`/`Ball`. |
| Unsupported match questions and provider errors | DONE for deterministic safety / [~] PARTIAL for live provider | Unknown/unanswerable match requests are refused or answered from verified facts; no unverified numeric answer is returned. | Provider availability and its exact failure UX need a real supported-model check. A prior local diagnostic in this session returned HTTP 404 for the configured `gemini-2.0-flash` default; the audit itself made no AI requests. |
| General cricket knowledge, strategy, history, dynamic unrelated questions | MISSING in current committed behavior | `server/tests/ai.test.js` explicitly verifies general cricket questions are refused without querying match data or invoking AI; routing is in `askMatch.js`. | Implementing this was a prior request but was reverted at the user's direction. It is not part of the current behavior. |
| Follow-up context and chat history | [~] PARTIAL | `AskMatchPanel.jsx` sends a bounded conversation history; backend resolves some match follow-ups using prior match questions. | History is client-session state; persistence across reloads and broad conversational context are not established. |
| API key remains backend-only; AI chat moderation | DONE by code inspection | Provider modules and server environment config are under `server/src`; no provider key pattern was found in `client/src` or `server/src`; `.env` is ignored and untracked. Moderation uses the same provider abstraction. | The scan was a narrow source scan, not a dedicated secret-scanner; verify deployment secret configuration separately. |

### M7. Engineering and Product Quality — 15 marks

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| Responsive mobile-first UI; theme support | DONE in code / [~] PARTIAL in viewport proof | Responsive Tailwind layout in `client/src/App.jsx` and components; `ThemeContext.jsx` and `index.css` provide themes. Client build passed. | No automated tablet/mobile viewport suite was run in this audit. |
| Loading, empty, success, and error states | [~] PARTIAL | Present across `App.jsx`, `AuthCard.jsx`, `DiscoveryPanel.jsx`, `AskMatchPanel.jsx`, and feature panels. | No exhaustive user-flow verification; public landing page only was inspected in browser. |
| Keyboard accessibility, screen-reader labels, contrast, focus states | [~] PARTIAL | Semantic sections, labels, status/alert/live-region roles, keyboard AI-orb controls, focus styles, and reduced-motion styles exist in client components/CSS. | No automated accessibility suite or complete manual assistive-technology audit exists. |
| API contract tests | DONE | `server/tests/contract.test.js` passed; full backend suite passed. | Contract tests do not cover every newer route documented in the app UI. |
| WebSocket tests | DONE in test harness | `server/tests/ws.test.js` passed replay, ordering, and 50-client case. | Actual browser reconnect and deployed WS are not verified. |
| Score calculation, legal-ball, prediction scoring tests | DONE | `scoring.test.js`, `predictions.test.js`; included in passing full suite. | No known unit-test gap for the covered helpers. |
| Setup instructions and project docs | DONE / [~] PARTIAL | `README.md` documents install, env setup, seed, tests/build/load test, and deployment. `docs/API.md` documents the core contract. | API docs omit several implemented directory, scorecard, poll, groups, admin, DLS, and insights routes. |
| Meaningful Git commits; CI/lint/client tests | [~] PARTIAL | Current commit subject is descriptive. No `.github/workflows` files, lint script, or client test runner were found. | Add CI, linting, and frontend component/integration tests; audit commit history separately if needed. |
| Stable deployed application | MISSING | `README.md` marks final deployment pending UI updates; only local URLs were available during this audit. | Deploy and verify HTTPS/WSS, database, secrets, health, and load behavior. |

### A. Extended Match Centre

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| Batting/bowling scorecards: batter runs, balls, 4s, 6s, strike rate; bowler overs, maidens, runs, wickets, economy; innings totals and extras | DONE | `server/src/services/scorecard.js::buildScorecardAndAnalytics`; `GET /api/matches/:id/scorecard`; `client/src/components/ScorecardPanel.jsx` and `CompletedMatchDetails.jsx`; `phase10.test.js` passed. | Real-world data completeness depends on stored delivery fields. |
| Dismissal descriptions/details and fall-of-wickets timeline | DONE | `scorecard.js` builds dismissal text and fall-of-wickets from stored wicket events; scorecard tests passed dismissal/FoW cases. | No known code gap for recorded wickets. |
| Striker/non-striker, active bowler, batting and bowling figures | DONE in available match state | Current players are included in match API data; `LiveMatchCard.jsx` renders player details; simulator test verifies striker/non-striker/bowler. | Real feed integration is not established. |
| Partnerships, over-by-over run chart, run-rate/worm graphs | DONE for recorded deliveries | Scorecard service produces partnership/over/chart series; scorecard tests passed. | Charts are only as complete as persisted ball data. |
| Completed-match summaries with exactly three key events | DONE in tested summary path | `server/src/services/inningsSummary.js`; `phase8.test.js` and `phase10.test.js` verify three highlights and recorded-event behavior. | No real completed official feed was tested. |
| Player of the Match / Man of the Match | DONE for stored awards; absent award is not invented | Completed-summary tests assert only stored Player of the Match awards are used. | Imported match data needs a real award field to display an award. |
| Wagon wheel/pitch map when location data exists | [~] PARTIAL | Scorecard service emits location points only when `Ball.location` has coordinates and reports availability flags. | No simulator location capture or real shot-location dataset was verified; charts correctly remain unavailable without data. |

### B. Enhanced Fan Zone

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| Replies, emoji reactions, usernames/profile details, pinned announcements | DONE in tested code paths | `server/src/routes/chat.js`, `ChatMessage.js`, `client/src/components/ChatRoom.jsx`; `phase9.test.js` passed chat extras. | Reconnection replay for missed chat messages is not established. |
| Connected fan count | DONE in code | Presence events in `wsHub.js` and `App.jsx`. | No multi-instance browser presence test was run here. |
| Poll creation/vote, one vote per user, percentages, countdown/auto-close/results | DONE in tested paths | `server/src/routes/polls.js`, `Poll.js`, `PollVote.js`, `PollsPanel.jsx`; `phase9.test.js`/`phase15.test.js` passed poll tests. | Production timer behavior across server restarts was not tested. |

### C. AI Match Predictor

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| Next-over runs, projected innings total, wicket/boundary probability, team win probabilities | DONE as labeled estimates | `server/src/services/matchInsights.js::buildMatchEstimates`; `InsightsPanel.jsx` renders results. | These are heuristic outputs, not model-calibrated predictions. |
| Uses score/overs/wickets and recent scoring/bowling performance | [~] PARTIAL | Current innings score and last 12 recorded deliveries are used in `matchInsights.js`. | No batter-specific or bowler-specific performance statistics are included. |
| Prediction vs actual outcomes; confidence/reliability | MISSING / PARTIAL | `accuracyTracking` is returned with `samplesEvaluated: 0` and `status: "Insufficient data"`; UI labels estimates as heuristic, not trained ML. | Persist prediction snapshots, compare to outcomes, and compute a supported reliability indicator. |

### D. Match Discovery and Classification

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| Men’s/women’s, Test/ODI/T20, international/domestic classification | [~] PARTIAL | `server/src/routes/directory.js` filters gender, format, and level; sample data includes men’s Test/ODI/T20 fixtures. | Women’s/domestic coverage is not evidenced by actual records or tests. |
| Competition/series/team/season/date/status filters, including combinations | DONE in route logic | `GET /api/directory/matches` applies the supplied filters; `phase11.test.js` covers directory filtering. | Database “series” currently maps from competition for stored matches; separate tour/series modeling is limited. |
| Bilateral series/tours, competition pages, series pages | [~] PARTIAL | Competition/tournament pages and series filter exist in `DiscoveryPanel.jsx` and directory routes. | No distinct tour/series entity or dedicated series page/API was found. |
| Live/upcoming/completed filters | DONE in code | Directory route supports status filtering; sample fixture set includes each status. | Availability of genuine fixtures is not established. |

### E. Priority 1 Features

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| Team profiles and player/team comparison | [~] PARTIAL | Team/player models and profile/compare routes exist in `directory.js`; UI is in `DiscoveryPanel.jsx`. | Team H2H falls back to static `SAMPLE_H2H`; player matchup statistics return “Insufficient data” rather than verified historical comparisons. |
| Tournament centre, points tables/standings | [~] PARTIAL | Tournament model/admin routes and tournament UI exist; fallback `SAMPLE_TOURNAMENTS` contains standings. | Sample standings are explicitly sample data; no verified standings calculation/update from match results was established. |
| Cricket records and milestones | [~] PARTIAL | Ball model/simulator records batter milestones; sample tournament fixture includes sample records. | No verified, general records service/API was found; sample record values must remain visibly labeled. |
| Match calendar | [~] PARTIAL | Directory fixtures include dates and the UI supports date filtering. | No external/verified fixture calendar feed or full calendar-specific test was found. |
| Favourite teams/players | DONE | Follow/unfollow/following API in `directory.js`, `Follow.js`, and Discovery UI; `phase14.test.js` passed persistence/duplicate-count behavior. | No known code gap in the tested follow flow. |
| Live graphs | DONE for available scorecard data | Scorecard series and charts are generated from balls and tested in `phase10.test.js`. | Depends on real delivery coverage. |
| Wagon wheel when shot-location data exists | [~] PARTIAL | Conditional location data and explicit availability flags in `scorecard.js`. | No shot-location feed/sample was verified. |

### F. Priority 2 Features

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| AI match preview | MISSING as AI; basic template preview exists | `buildMatchPreview` in `server/src/services/matchInsights.js` returns a deterministic summary. | No AI preview generation was found. |
| Match review | DONE as a fact-based summary | `buildMatchReview` uses stored innings totals/chase calculations; `phase12.test.js` passed. | Real provider/official match data was not tested. |
| AI qualification predictor | MISSING | Tournament schema has qualification text, but no qualification probability/calculation service was found. | Implement only if this remains in the agreed scope. |
| Venue and pitch analysis | MISSING | Match data has venue fields; no venue/pitch analysis service was found. | Add verified venue/pitch datasets and analysis if required. |
| DLS calculator | [~] PARTIAL | Admin `POST /api/admin/dls` has tested ICC Standard Edition calculation (`phase15.test.js`). The general `POST /api/matches/:id/dls` intentionally returns `501` because verified resource tables are not bundled (`matchInsights.js::getDlsStatus`). | Make the verified calculator/table availability consistent and document the supported endpoint. |
| Multi-match dashboard | [~] PARTIAL | Home renders multiple match cards; server creates two independent demo matches and `phase15.test.js` covers independent state. | App WebSocket connects to the selected match only; other home cards can become stale until refresh. |

### G. AI Match Ask — Expanded Capabilities

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| Gemini answers general rules, terminology, tactics, history, and player knowledge | MISSING in current committed behavior | `ai.test.js` explicitly tests refusal of general questions without invoking AI. | This expanded behavior was previously attempted and later reverted at the user’s request. |
| Match-specific answers use actual stored Krikbuzz data | DONE for supported match facts | `computeMatchFacts` reads `Match` and `Ball`; numeric guard/fact drafts prevent unsupported statistics. | Ensure the live provider/model is available if AI wording is expected. |
| Combine general knowledge and live data; dynamically process unrelated questions | MISSING in current committed behavior | Question classifier and answer planner focus on match-grounded intents; tests require general questions to be refused. | Not supported in current build. |
| Follow-ups/conversation history | [~] PARTIAL | UI sends a bounded history; server resolves some match-context follow-ups. | No persisted conversation history or general conversational follow-up was verified. |
| Provider failures and API-key handling | [~] PARTIAL | Provider calls are server-side; errors/fallbacks exist; API key scan found no source leak. | Live provider configuration was not tested during this audit. A prior local diagnostic for the default Gemini model returned 404; revalidate supported model configuration before relying on AI. |

### H. Admin Dashboard

| Requirement | Status | Evidence | Remaining |
|---|---|---|---|
| Separate Admin login, protected dashboard, backend authorization | DONE | Admin tab/navigation and role-gated UI in `App.jsx`; `router.use(requireAuth, requireAdmin)` in `server/src/routes/admin.js`; auth/admin tests passed. | No authenticated browser walkthrough was performed. |
| Match management, poll/announcement management, DLS, user/settings/log controls | DONE in implemented routes/UI | `admin.js` and `client/src/components/AdminDashboard.jsx`; admin API tests passed. | Notification administration is not equivalent to a server push-notification service. |
| Backend authorization on every admin action | DONE by route-wide middleware and tests | Admin router guard plus auth/phase14 tests. | Continue adding authorization tests for any future admin route. |
| No match simulation controls exposed in Admin Dashboard | DONE | `AdminDashboard.jsx` does not expose simulator controls; simulator endpoint remains separately admin-protected in `routes/matches.js`. | No known UI gap. |

### Bonus Features — Up to +30 marks

| Bonus | Status | Evidence | Remaining |
|---|---|---|---|
| Wicket push notifications working live | [~] PARTIAL | `App.jsx` uses browser `Notification` after permission and a fresh live ball. | No push subscription, server push delivery, or service-worker push handler was found; browser notifications are not verified push notifications. |
| Installable PWA | [~] PARTIAL | `client/public/manifest.webmanifest`, service worker, and registration in `client/src/main.jsx`; install UI exists. | Build passed, but browser installability/installation was not exercised. |
| Offline cached scorecard | [~] PARTIAL | `client/public/sw.js` uses network-first scorecard caching with cache fallback. | Offline runtime behavior and cache availability were not tested; install-time cache errors are silently ignored. |
| Voice Ask the Match | [~] PARTIAL | `AskMatchPanel.jsx` feature-detects `SpeechRecognition`/`webkitSpeechRecognition` and submits captured text. | Browser support, permissions, recognition errors, and end-to-end voice use were not tested. |

### Technical and Security Audit

| Area | Status | Evidence | Remaining |
|---|---|---|---|
| Frontend-to-backend API/WebSocket integration | DONE in code / [~] PARTIAL at runtime | `client/src/services/api.js`, `wsClient.js`, `client/vite.config.js`, and Express route mounts in `server/src/app.js` align on local `/api`, `/ws` proxying. Health and match-list local GETs succeeded. | Full authenticated browser flow and production-origin integration were not tested. |
| Database and environment-variable usage | [~] PARTIAL | `server/src/config/env.js` reads root/server dotenv files; `server/src/index.js` requires `MONGODB_URI` and `JWT_SECRET`; `.env.example` documents placeholders. | Production secret rotation, access scope, and database restart durability were not tested. |
| Embedded API keys/secrets | DONE for narrow source scan | No common Gemini/OpenAI-style key pattern was found in `client/src` or `server/src`; `.env` is ignored and is not tracked. | This was not a full secret-scanner; scan all history and deployment settings separately. |
| Input validation | DONE on audited endpoints | Auth, prediction, chat, Ask, poll, directory, and simulate routes perform route-specific checks; associated negative-path tests passed. | Validation is not uniform across every newer admin/directory endpoint; see route-specific tests/docs. |
| Authentication and authorization | DONE for tested protected actions | JWT middleware and role guards; auth and admin tests passed. | No production token/storage threat model was performed. |
| Rate limiting | [~] PARTIAL | Chat has the required user limiter and passing `429` test. | Limiter is process-local; no global limit for login/Ask or cross-instance chat limit was verified. |
| Error handling | [~] PARTIAL | `apiRequest` surfaces non-2xx messages; server routes use a global error handler and log 5xx errors. Provider/moderation fallbacks exist. | Generic client-facing 500 responses and swallowed optional cache/registration errors can make diagnosis difficult; live provider errors need a supported-model check. |
| Fake/sample data presentation | [~] PARTIAL | API flags sample/demo rows; simulator marks them as demo; directory fixtures and records are labeled in data. | UI does not consistently show these flags, and simulator matches carry a live status. |
| Duplicate requests/WebSocket connections; memory leaks | [?] NOT VERIFIED | Main App closes its match socket and clears the scorecard timer on effect cleanup; WS client closes reconnect timers. | No automated request-count, heap, or long-duration reconnect test was run. |
| Navigation/buttons and browser console health | [?] NOT VERIFIED | Current shared browser was logged out on the public landing page; its latest snapshot rendered a live-demo preview. | No exhaustive button/navigation smoke test or authenticated browser console/network audit was performed. |
| Regressions in existing features | DONE for server-tested behavior / [~] PARTIAL overall | All 61 server tests and client production build passed. | Test/build success does not establish end-to-end, real-provider, or production-database behavior. |

## Part 4 — Missing and Partial Features

| Priority | Gap and impact | Evidence paths/components | Recommended next action |
|---|---|---|---|
| Critical | Simulated matches are returned as live and are not consistently identified as demo/sample in the home UI. This risks presenting generated data as official live data. | `server/src/index.js`, `server/src/services/simulator.js`, `server/src/models/Match.js`, `client/src/App.jsx`; runtime `GET /api/matches` returned live demo records with `isDemo: true` and `isSampleData: true`. | Use a verified live feed, or surface a clear persistent “Simulated Demo” label wherever these records are shown. |
| High | Real MongoDB persistence across refresh/restart is unverified. | `server/src/config/db.js`, models, test files; tests passed but no `MONGODB_TEST_URI` was supplied. | Add/run a real MongoDB integration test that writes, restarts, and reads match/ball/prediction/chat state. |
| High | WebSocket reconnect/no-loss behavior is not fully proven, and replay payloads are less complete than live payloads. | `server/src/services/wsHub.js`, `client/src/services/wsClient.js`, `server/tests/ws.test.js`. | Add disconnect-during-delivery tests and assert replay/live payload parity, sequence continuity, and chat recovery. |
| High | Ask the Match does not answer general cricket questions; configured Gemini default had a prior local 404 diagnostic. | `server/src/services/askMatch.js`, `server/src/services/ai/gemini.js`, `server/tests/ai.test.js`. | Decide whether the expanded general-knowledge scope is active; if so, configure a supported model and add mocked plus quota-safe live acceptance tests. |
| High | Multi-match home cards are not all continuously streamed; only the selected match has a WebSocket connection. | `client/src/App.jsx`, `client/src/services/wsClient.js`. | Either explicitly make cards snapshots or implement/update a bounded multi-match refresh/stream strategy and test freshness. |
| Medium | Chat rate limits are in-memory and can be bypassed across backend instances; missed chat messages are not shown to replay automatically after reconnect. | `server/src/middleware/rateLimit.js`, `server/src/routes/chat.js`, `client/src/App.jsx`. | Use shared rate-limit state and refresh chat history on reconnect if multi-instance/reconnect guarantees are required. |
| Medium | AI predictor does not use batter/bowler-specific stats or evaluate accuracy; reports zero evaluated samples. | `server/src/services/matchInsights.js`, `client/src/components/InsightsPanel.jsx`. | Keep estimates clearly labeled; implement data-backed calibration and tracking before claiming reliability. |
| Medium | Directory comparisons, standings, records, and fixtures include static sample data; actual historical/statistical sources are not established. | `server/src/services/sampleDirectory.js`, `server/src/routes/directory.js`, `DiscoveryPanel.jsx`. | Keep sample flags visible; connect verified sources or return “insufficient data” instead of implying official stats. |
| Medium | API documentation is behind the implemented API surface; no CI, lint script, or client tests were found. | `docs/API.md`, `README.md`, `package.json`, repository workflow inventory. | Update API docs and add CI, linting, and frontend tests. |
| Medium | Deployment and full authenticated/browser QA are pending. | `README.md` deployment section; current browser view was logged out. | Deploy with verified DB/secrets/HTTPS/WSS; run authenticated desktop/mobile/accessibility smoke tests. |
| Low | PWA offline, voice, and push bonus behaviors are code-present but not runtime-verified; push service itself is absent. | `client/public/sw.js`, `manifest.webmanifest`, `main.jsx`, `AskMatchPanel.jsx`, `App.jsx`. | Verify in supported browsers; add actual push infrastructure only if bonus scope remains desired. |

## Part 5 — Testing Report

| Check | Result | Notes |
|---|---|---|
| `npm test --prefix server` | **PASS — 61/61 tests** | Run during this audit. Includes auth, scoring, predictions, chat, API contract, match/simulator, scorecard, directory, admin, and WebSocket tests. |
| WebSocket 50-client test | **PASS** | Included in the full server suite; checks delivery latency/order/replay in the test harness. The separate README load-test command was not run. |
| `npm run build --prefix client` | **PASS** | Vite production build completed successfully. |
| Real MongoDB persistence/restart | **NOT RUN** | No `MONGODB_TEST_URI` was supplied for a production-like persistence test. |
| Real Gemini/Groq/OpenRouter response | **NOT RUN during this audit** | No external AI calls were made. A prior local diagnostic in this session returned 404 for the configured Gemini default model; do not treat mocked AI tests as provider availability evidence. |
| Authenticated browser flows / full UI E2E | **NOT RUN** | Shared browser was on the logged-out public landing page. No client E2E suite exists. |
| Accessibility automation/manual screen-reader audit | **NOT RUN** | Some accessibility patterns exist in code, but no full audit evidence exists. |
| Lint/type-check | **NOT AVAILABLE** | No lint or type-check script was found in the package manifests. |
| Separate deployed 50-client load test | **NOT RUN** | The test-suite WS case passed; no external/deployed load test was performed. |

## Part 6 — Final Implementation Roadmap

### 1. Critical mandatory requirements

1. Prevent simulated fixtures from being mistaken for official live matches: obtain verified live data or display unmistakable demo/sample labeling.
2. Validate persistent match/ball/auth/chat/prediction behavior with a real MongoDB integration and restart test.
3. Add an end-to-end WebSocket disconnect/reconnect test proving no lost/duplicated deliveries and equivalent replay payloads.
4. Verify the configured AI provider/model before claiming AI availability; keep deterministic fact-safe behavior when the provider is unavailable.

### 2. Remaining mandatory requirements

1. Complete the API contract documentation for every implemented route.
2. Add CI, linting, client tests, and automated accessibility checks.
3. Add authenticated browser smoke tests for fan and admin flows, plus mobile/tablet layout checks.
4. Confirm chat reconnection history and rate-limit semantics under the intended single- or multi-instance deployment.

### 3. Priority 1 additions

1. Use verified data for team/player comparisons, tournament standings, records, and calendar fixtures; visibly label every sample response.
2. Verify sample/demo flags are displayed on all discovery, dashboard, scorecard, and tournament surfaces.
3. Verify real scoring charts and location-based visualizations only render when their source data exists.

### 4. Priority 2 additions

1. Add a genuinely AI-generated match preview if still required; current preview is a template.
2. Add an evidence-backed qualification predictor and venue/pitch analysis only with suitable data.
3. Complete DLS availability consistently using verified resources; retain the current refusal rather than inventing results.
4. Make multi-match dashboard freshness explicit or maintain live updates for every displayed match.
5. Add model-backed predictor inputs and outcome accuracy tracking; retain clear heuristic labels until then.

### 5. Bonus features

1. Verify installability and offline scorecard caching on target browsers.
2. Verify voice recognition permissions/support and error states.
3. Treat browser notifications as distinct from push; add push subscription/delivery only if that bonus is pursued.

### 6. Final polish and deployment

1. Complete API/setup documentation and CI checks.
2. Deploy with production MongoDB, protected secrets, HTTPS/WSS, and health monitoring.
3. Run authenticated desktop/mobile, reconnect, offline, and accessibility checks against the deployed app.
4. Preserve the distinction between sample/simulated data and verified match data in every UI/API surface.

**Excluded features remain excluded:** quizzes, achievement badges, shareable prediction cards, news feed, and voice commentary are not listed as missing work or recommended roadmap items.
