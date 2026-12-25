# Krikbuzz Live - Official Competition Audit

Audit date: 2026-12-25

## 1. Audit metadata

- Branch: `master`
- HEAD: `264e9c3a71738e53f1b90f58de39655ec243b953`
- Worktree before this report:
  - Modified: [client/src/App.jsx](./client/src/App.jsx) (home-card score lookup change; preserved)
  - Untracked: [PROJECT_AUDIT_CHECKLIST.md](./PROJECT_AUDIT_CHECKLIST.md) (previous audit; preserved)
  - `OFFICIAL_COMPETITION_AUDIT.md` did not exist.
- Scope: repository review against the official competition statement in the supplied attachment. The previous audit was treated as historical context, not as the source of truth.
- Limitations: no destructive operations were run. No deployment, real MongoDB restart test, real Redis cluster test, or live external AI-provider request was performed. `MONGODB_TEST_URI` was not set. A local API and simulator were available for read-only runtime checks.
- No application source, dependency, or previous audit file was changed for this audit.

## 2. Executive summary

**Estimated mandatory implementation readiness: approximately 85%.** This is a qualitative engineering estimate based on the M1-M7 percentages below, not an official competition score or prediction of marks.

The project implements the required API surface, server-side authentication and role checks, scoring/prediction logic, match-specific chat, fact-grounded Ask the Match, and an always-running simulator for match ID `demo`. The backend suite passed, the client production build passed, and a local simulator/API/WebSocket check confirmed an advancing `demo` sequence and one successful disconnect/reconnect replay.

The strongest areas are authentication/roles, prediction scoring and locking, and the deterministic match-facts pipeline. The biggest remaining risks are that simulator persistence across a process restart is not demonstrated by a test, the 50-client WebSocket test is a synthetic in-process hub test rather than a deployment load test, replay and live payloads do not contain all the same optional fields, Redis has not been tested against a real Redis service, and frontend deployment/accessibility have not been verified.

**Evaluation readiness:** The core is credible for a code walkthrough, but submit with explicit caveats and close the P1 verification gaps below. No mandatory feature is conclusively absent from code; several operational requirements are only partially verified.

## 3. Mandatory M1-M7 scorecard

Percentages below estimate implementation readiness only; they are not competition marks.

| Area | Official marks | Status | Estimated readiness | Evidence and remaining work |
|---|---:|---|---:|---|
| M1. Authentication and roles | 10 | DONE | 95% | Signup uses bcrypt hashing; tokens are verified on protected routes; signup forces the `fan` role; admin middleware checks the database-backed user role. See [server/src/routes/auth.js](./server/src/routes/auth.js), [server/src/middleware/auth.js](./server/src/middleware/auth.js), and [server/tests/auth.test.js](./server/tests/auth.test.js). Backend tests exercise auth and unauthorized admin behavior. Real-database persistence was not tested. |
| M2. Live feed and data model | 12 | PARTIAL | 84% | `ensureDemoMatch('demo')` creates/loads the exact required match; the default interval is 2500 ms; persisted sequence numbers are unique by `(matchId, seq)`; legal-ball, score and wicket logic is covered by tests. Local runtime checks observed `demo` as live with simulation enabled and sequence deltas of 1, 1, and 2 over three approximately 3-second polls. Restart persistence and an entire simulator cycle were not exercised. A long awaited summary/scoring operation or database slowdown can delay a later tick. |
| M3. Realtime WebSocket | 20 | PARTIAL | 76% | `/ws` registers the client before querying stored balls, replays in sequence order, buffers live arrivals during replay, and deduplicates buffered balls. Automated tests passed, including a 50-socket test with an asserted delivery bound below one second. One manual local disconnect/reconnect replay also passed. The 50-client test uses an in-memory replay callback, not MongoDB or a deployment. No true network-outage/browser lifecycle test exists; payload fields differ between replay and live events; backpressure and production capacity are unverified. |
| M4. Predictions and leaderboard | 15 | DONE | 96% | Valid buckets are constrained to `0-5`, `6-10`, and `11+`; started overs lock; duplicate predictions return 409 and are guarded by a unique compound Mongo index; scoring implements 10/3/0; leaderboard aggregation is implemented. See [server/src/routes/predictions.js](./server/src/routes/predictions.js), [server/src/services/predictionEngine.js](./server/src/services/predictionEngine.js), [server/src/models/Prediction.js](./server/src/models/Prediction.js), and [server/tests/predictions.test.js](./server/tests/predictions.test.js). A real Mongo uniqueness/race test was not run. |
| M5. Fan chat | 10 | PARTIAL | 82% | Chat is match-specific, persisted, broadcast after moderation, and limited to five messages per user per 10 seconds. Blocked messages return 422 before save/broadcast; stored history can be fetched. See [server/src/routes/chat.js](./server/src/routes/chat.js), [server/src/services/moderation.js](./server/src/services/moderation.js), and [server/tests/chat.test.js](./server/tests/chat.test.js). A WebSocket reconnect does not replay missed chat messages; the client loads history when the selected match changes, but does not refetch it merely because the socket reconnects. Live LLM moderation was not verified. |
| M6. AI features | 18 | PARTIAL | 84% | Commentary is emitted after the ball event and has a verified template fallback; Ask the Match derives facts from stored match/ball data, checks AI numeric claims, and refuses unsupported topics; moderation invokes an LLM when configured and falls back to a word filter. Tests use injected AI functions and do not demonstrate a live provider request. Numeric validation does not prove every nonnumeric AI statement is factually supported. General cricket knowledge is optional under the official statement and its absence is not a defect. |
| M7. Engineering and product quality | 15 | PARTIAL | 82% | Responsive React/Vite UI, semantic/ARIA labels, loading/error/empty UI patterns, documented API, and a passing production build are present. Backend contract/unit/WebSocket tests passed. No frontend end-to-end, screen-reader, browser-offline, deployed-link, or production stability check was performed. README still identifies final deployment as pending. |

## 4. API contract compliance

The backend contract tests passed as part of `npm test --prefix server`. The contract suite stubs model operations in memory; it validates routes and response behavior, not real database durability. Local runtime checks separately confirmed the health route and the demo match.

| Endpoint | Official contract | Implementation and test evidence | Status |
|---|---|---|---|
| `GET /api/health` | `200 { "status": "ok" }` | Implemented in [server/src/app.js](./server/src/app.js); contract test passed; local runtime returned `ok`. | DONE |
| `POST /api/auth/signup` | `{email,password,name}`; returns token and user | Validates input, hashes with bcrypt, forces role `fan`, returns 201. Auth and contract tests passed. | DONE |
| `POST /api/auth/login` | `{email,password}`; returns token and user | Compares bcrypt hash, issues JWT. Auth and contract tests passed. | DONE |
| `GET /api/matches` | List matches including demo | Returns public JSON for stored matches. Contract test and local `demo` lookup passed. | DONE |
| `GET /api/matches/:id/balls?since=<seq>` | `{ "balls": [...] }`, ascending after cursor | Queries persisted `Ball` records with `seq > since`, sorts ascending, validates a nonnegative cursor. No pagination cap; large history reads can grow. | DONE, scale caveat |
| `WS /ws?matchId=<id>&since=<seq>` | Ball event has `type: "ball"` and increasing integer `seq` | Implemented in [server/src/services/wsHub.js](./server/src/services/wsHub.js), using persisted replay and live event fan-out. Unit, 50-client, and one local reconnect check passed. | PARTIAL; see section 6 |
| `POST /api/matches/:id/predictions` | `{innings,over,bucket}`; permitted buckets only | Authenticated route validates inputs and locks started overs. Duplicate/late cases and scoring tested. | DONE |
| `GET /api/matches/:id/leaderboard` | Accessible leaderboard | Public route aggregates scored predictions; contract and prediction tests passed. | DONE |
| `POST /api/matches/:id/chat` | `{text}`; moderation before save/broadcast | Authenticated, rate-limited route; 422 moderation rejection and no-save/no-broadcast case tested. | DONE; provider NOT VERIFIED |
| `POST /api/matches/:id/ask` | `{question}` -> `{ "answer": "..." }` | Validates question length and returns the answer object. Fact retrieval, refusal and numeric guard tested with in-memory model data and injected AI. | DONE in tests; provider NOT VERIFIED |
| `POST /api/matches/:id/simulate` | Admin only | Route uses `requireAuth` and `requireAdmin`; fan/admin behavior and simulation lifecycle tested. | DONE |

## 5. Demo simulator verification

- **Exact ID:** `demo`. [server/src/services/simulator.js](./server/src/services/simulator.js) defines a `demo` preset; [server/src/index.js](./server/src/index.js) ensures and starts it by default when `SIMULATOR_ENABLED` is not `false`.
- **Startup/resume:** `ensureDemoMatch` creates a live simulator match if absent. On startup it reconciles `currentSeq` with the highest persisted ball sequence. Match and ball schemas are Mongoose-backed.
- **Cadence:** default interval is 2500 ms, with a 500 ms lower bound. Three local polls about three seconds apart observed sequence increments `+1`, `+1`, `+2`; the match reported `simulatorEnabled=true` and `simulationSpeedMs=2500`.
- **Looping:** `advanceMatchOnce` moves from innings break to innings two and, after a completed phase, starts a new cycle without resetting `currentSeq`. `startSimulatorLoop` repeatedly calls it. This supports the intended infinite loop by code inspection, but an entire match cycle was not observed in this audit.
- **Persistence/order:** each `Ball` is created before the updated `Match` is saved and before the ball event is emitted. The unique `(matchId, seq)` index prevents duplicate persisted sequence values. Startup repairs a match sequence that trails the highest stored ball.
- **Scoring:** scoring helpers account for legal deliveries, extras, wickets and run rate; [server/tests/scoring.test.js](./server/tests/scoring.test.js) and the broader suite passed.
- **Runtime API evidence:** local `GET /api/health` returned `ok`; the `demo` match was present and live. A read using `/api/matches/demo/balls?since=...` returned a persisted next ball.
- **Unverified:** no deliberate server restart was performed, no `MONGODB_TEST_URI` was provided, and the audit did not observe an entire infinite loop. Therefore refresh/restart durability is NOT VERIFIED here.
- **Timing risk:** the interval has a `runningTick` guard. A tick awaits commentary, completed-over scoring, and innings-summary work before releasing that guard. A slow dependency can cause a later tick to be skipped/delayed; the observed short sample does not prove a hard maximum inter-ball latency under failures or innings transitions.
- **Write-failure risk:** ball and match writes are separate operations rather than a transaction. If ball creation succeeds but match save fails, the in-process match sequence may lag and the next attempt can collide with the unique ball index until state is repaired. This recovery case is not covered by tests.

## 6. WebSocket and reconnection technical analysis

### Message lifecycle

1. [client/src/services/wsClient.js](./client/src/services/wsClient.js) builds `/ws?matchId=...&since=<lastSeq>`, tracks `lastSeq` in the socket closure, drops duplicate/old ball sequences, and reconnects with exponential backoff capped at 10 seconds.
2. On connection, [server/src/services/wsHub.js](./server/src/services/wsHub.js) adds the client to its match room and marks it replaying before starting the asynchronous database query.
3. The replay query fetches all persisted balls whose sequence is greater than `since`, sorted ascending.
4. Live events arriving while the query runs are buffered. The hub sends replay balls, sorts buffered sequence events, orders a ball before same-sequence commentary, drops duplicate buffered balls, then switches the socket to live delivery.
5. The client uses a high-water sequence and a bounded seen-sequence set to ignore duplicate balls. On a full page reload the closure is recreated; the last sequence is not stored in durable browser storage.

### Verification evidence

- `server/tests/ws.test.js` verifies live arrivals during replay are buffered, ordered and deduplicated.
- Its 50-client test opens 50 real WebSocket clients against a local test HTTP server and asserts delivery under one second, strict sequence lists, and replay/live receipt. The replay callback is in-memory; it is not a MongoDB-backed or deployed load test. Despite the test title, it does not disconnect clients mid-stream.
- A separate read-only local runtime check intentionally closed one socket, waited for a new persisted ball, then reconnected with the last received sequence. Last received was `19267`; the head before reconnect was `19268`; reconnect delivered `[19268, 19269]` in contiguous order. This demonstrates one local close/reconnect path, not a physical network outage or broad reliability.

### Gaps and failure risks

- **Replay/live payload parity:** `formatBallMessage` includes the core ball fields and scoreboard, but omits fields present on live events such as `batterRuns`, `batterMilestones`, `currentPlayers`, `oversLimit`, and `simulatorEnabled`. A reconnecting UI can therefore initially lack optional state until a later event or HTTP refresh.
- **Chat recovery:** chat is not part of sequence-based ball replay. Persisted history can be fetched through `GET /api/matches/:id/chat`, but the frontend does not refetch it on each automatic socket reconnect.
- **Backpressure:** there is no explicit `bufferedAmount` check, slow-client policy, per-IP socket cap, or bounded replay batch. `GET /balls` and WS replay can read an unbounded event history.
- **Horizontal scale:** room sets and socket fan-out are per process. Redis pub/sub can distribute events but is non-durable and does not provide socket backpressure, simulator ownership, sticky-upgrade configuration, or database capacity.
- **100k claim:** not tested and must not be claimed. Section 11 provides a defensible walkthrough answer.
- **AI interaction:** ball persistence and ball broadcast occur before commentary generation. This keeps the current delivery from waiting on the AI response, but the simulator tick itself awaits the work before proceeding to the next tick.

## 7. AI safety and reliability

### A. Ball-by-ball commentary

- The simulator persists the ball and updated score, emits the ball event, then requests commentary. Commentary events carry the same `matchId`, `cycleId`, and `seq`.
- [server/src/services/commentary.js](./server/src/services/commentary.js) uses ball-derived context, a 2-second AI timeout, a process-local cap of 20 AI commentary calls per minute, a numeric/event-faithfulness check, and deterministic delivery-specific template fallback. Thus every normal completed generation can produce a one-line comment, but not every ball is necessarily LLM-generated.
- [server/tests/ai.test.js](./server/tests/ai.test.js) verifies AI/template modes, rejects invented wicket/boundary language, and verifies the ball event precedes the matching commentary event.
- A live provider call and the impact of provider/database latency on subsequent simulator ticks were NOT VERIFIED.

### B. Ask the Match

- [server/src/services/askMatch.js](./server/src/services/askMatch.js) reads the current match and stored balls, computes batter/bowler/over/innings/chase facts in application code, constructs a question-specific fact plan, and refuses unsupported topics.
- If AI is configured, the prompt supplies verified facts and a deterministic draft. `verifyNoInventedNumbers` rejects answer numbers not present in the facts, draft, or question; rejected/error output falls back to the verified draft. Tests cover score/stat facts, refusals, injected AI hallucinating a number, and follow-up handling.
- Protection is real but not absolute: the explicit validator is numeric, while nonnumeric qualitative statements rely on prompt constraints and fallback. Feature coverage is keyword/intent bounded rather than general cricket knowledge. General knowledge is optional under this competition statement.
- The endpoint returns the required `{answer}` response. Tests use in-memory model stubs and injected AI functions; a live provider call is NOT VERIFIED.

### C. AI moderation

- [server/src/routes/chat.js](./server/src/routes/chat.js) calls `moderateMessage` before creating or publishing a message. Rejection returns 422. Tests verify a rejected message is neither saved nor broadcast.
- [server/src/services/moderation.js](./server/src/services/moderation.js) calls the configured provider when available, with a 3-second timeout, then falls back to a deterministic word filter on unavailable/failed AI.
- AI provider selection and secrets are server-side through [server/src/services/ai/index.js](./server/src/services/ai/index.js) and provider modules. Tests stub the provider; real provider moderation and key configuration are NOT VERIFIED.
- The fallback word filter is intentionally limited and cannot be treated as equivalent to robust contextual moderation. A moderation request can delay that chat submission, but it is separate from ball persistence/broadcast.

## 8. Good-to-have assessment (not mandatory marks)

| Item | Status | Evidence and limitations |
|---|---|---|
| G1. Redis pub/sub | PARTIAL | [server/src/config/redis.js](./server/src/config/redis.js), [server/src/services/eventBus.js](./server/src/services/eventBus.js), and [server/src/index.js](./server/src/index.js) implement optional publication/subscription and avoid echoing an instance's own events. [server/tests/phase8.test.js](./server/tests/phase8.test.js) uses an in-memory broker, not Redis. No real two-instance test was run. There is no simulator leader/ownership lock, so starting the default simulator on multiple instances can cause sequence/write races. Pub/sub is non-durable. |
| G2. Three-highlight innings summary | PARTIAL | [server/src/services/inningsSummary.js](./server/src/services/inningsSummary.js) computes facts from stored balls and persists exactly three highlights, using AI if configured and deterministic fact-based fallback otherwise. Tests verify three highlights in template and injected-AI paths. AI factuality beyond the prompt/shape validation and a real completed-innings runtime are NOT VERIFIED. This does not reduce mandatory marks. |

## 9. Bonus features (up to +30 total; no individual allocation inferred)

| Feature | Assessment | Evidence and limitation |
|---|---|---|
| Wicket push notifications | PARTIAL | [client/src/App.jsx](./client/src/App.jsx) requests browser `Notification` permission and emits notifications from live WebSocket events for wickets, boundaries, and milestones. This is page/browser notification behavior, not a server push subscription delivered while the app is closed; no push service, subscription endpoint, or service-worker push handler was found. Not browser-tested. |
| PWA/offline scorecard | PARTIAL / NOT VERIFIED | [client/public/manifest.webmanifest](./client/public/manifest.webmanifest) and [client/public/sw.js](./client/public/sw.js) provide a manifest, app-shell cache and network-first scorecard API cache with cache fallback. This is more than a manifest alone, but installability and a usable offline scorecard after a prior fetch were not tested in a browser. |
| Voice Ask the Match | PARTIAL / NOT VERIFIED | [client/src/components/AskMatchPanel.jsx](./client/src/components/AskMatchPanel.jsx) uses the browser SpeechRecognition API when present, transcribes, and submits through the existing Ask flow. It is browser-dependent; actual microphone permission, recognition, and submission were not tested end-to-end. |

## 10. Additional product features (outside mandatory rubric)

These features should remain separate from mandatory scoring. Presence in code does not establish that all data is live, externally verified, or production-ready.

| Feature group | Audit finding |
|---|---|
| Extended match centre, completed scorecards, dismissals, FoW, partnerships and charts | Implemented through [server/src/services/scorecard.js](./server/src/services/scorecard.js), match routes, and client panels. [server/tests/phase10.test.js](./server/tests/phase10.test.js) covers innings totals, batter/bowler figures, a caught dismissal with bowler/fielder, partnerships, FoW and chart-series data. Where recorded ball events are absent, the implementation avoids inventing entries; the actual stored-data behavior on production matches was not independently sampled beyond the demo feed. |
| Player/team profiles, comparisons, tournament centre, calendar, discovery, multi-match dashboard | Present in the client panels and server directory/sample-data services. Sample directory content is seeded application data, not evidence of a live external sports-data feed. |
| Favourite teams/players | Follow/unfollow server logic and tests exist in [server/tests/phase14.test.js](./server/tests/phase14.test.js). The test covers duplicate prevention and follower-count updates using stubs. |
| AI match predictor, preview/review, venue/pitch analysis | [server/src/services/matchInsights.js](./server/src/services/matchInsights.js) labels the match estimates as a transparent heuristic, not a trained ML model; preview/review text is code-generated from available match fields. Do not present the estimates as an independently validated model or external pitch/weather analysis. |
| DLS calculator | The current API returns HTTP 501 with an explicit unavailable reason because verified ICC resource tables are not bundled. It does not claim or invent a DLS result. |
| Fan zone, replies, reactions, polls | Implemented in chat/poll routes and client components. [server/tests/phase9.test.js](./server/tests/phase9.test.js) covers one-vote behavior, poll close handling, replies, reactions and admin pinning. |
| Admin dashboard and management | Client and server admin routes exist; permissions are server enforced through `requireAdmin`. Full production administration behavior was not runtime-tested. |
| Completed-match player award | Scorecard tests confirm the Player of the Match is absent when no stored award exists and contribution can be derived from recorded stats when an award is stored. No random award generation is part of the verified behavior. |

## 11. Official walkthrough preparation

### Question 1: How does a reconnecting fan receive missed balls?

The client retains its highest ball sequence in the socket instance and reconnects with `since=<lastSeq>` using capped exponential backoff. The server first registers the client in the match room and marks it as replaying, then queries persisted `Ball` documents for `seq > since` in ascending order. While that query runs, incoming live events are buffered. The server sends replay balls, sorts and drains buffered events, skips duplicate ball sequences, and then switches the client to live mode. The client also ignores already-seen or non-increasing sequences.

Evidence: [client/src/services/wsClient.js](./client/src/services/wsClient.js), [server/src/services/wsHub.js](./server/src/services/wsHub.js), [server/src/models/Ball.js](./server/src/models/Ball.js).

The local manual disconnect/reconnect check resumed at sequence 19268 after last receiving 19267 and then received 19269 live, in order. The automated suite covers replay buffering and 50 connected clients, but does not simulate a real network outage. A browser page reload loses the socket closure's cursor unless an initial cursor is separately supplied. Chat messages are not replayed by this ball sequence flow. Replay/live optional payload fields differ. Therefore the accurate claim is that the sequence replay path works in a focused local check, not that every network failure or chat gap is solved.

### Question 2: How do you stop AI from inventing statistics?

The API retrieves the match and current-cycle ball records. Application code computes totals, strike rates, economy, run rate, wickets, extras, over facts, and chase calculations. A question planner builds a restricted fact payload and deterministic answer draft. If an AI provider is configured, the prompt permits only those verified facts; a numeric guard rejects any number in the AI answer not found among supplied facts, the draft, or the question. On rejection or provider error, the response falls back to the deterministic draft. Questions outside supported stored-match scope are refused.

Evidence: [server/src/services/askMatch.js](./server/src/services/askMatch.js), [server/src/routes/ai.js](./server/src/routes/ai.js), [server/tests/ai.test.js](./server/tests/ai.test.js).

This is tested against injected AI responses, including an invented score. Be candid that numeric validation is not a complete semantic proof of every nonnumeric claim, the supported question set is bounded, and no live external provider request was made during this audit.

### Question 3: What breaks first at 100,000 fans?

The repository has no 100,000-client test; do not claim support at that scale. The first likely constraints are:

1. **Socket process/fan-out:** each process stores room membership in memory and synchronously iterates every socket for each event. CPU, event-loop time, memory, and per-socket send buffers grow with connected clients; there is no explicit backpressure or slow-client eviction policy.
2. **Replay and storage:** replay queries have no page/limit, and each ball is persisted individually while match score documents are saved. A large reconnect storm can amplify MongoDB reads and concurrent writes.
3. **Horizontal coordination:** optional Redis pub/sub distributes transient events but is not durable and does not elect one simulator owner. Multiple instances can independently start the demo loop and race on match sequence state. Load-balancer WebSocket upgrade routing, sticky/session strategy and multi-instance behavior have not been deployed or validated.
4. **AI and moderation:** provider quotas, latency and failures limit AI commentary/moderation throughput. Commentary is capped at 20 provider calls per minute per process; fallbacks protect functionality but do not increase model capacity.
5. **Operations:** no verified production capacity, dashboards, alerting, autoscaling, recovery drill, or load-test data is available in this audit.

The responsible answer is to describe the 50-client test as a small hub-level check, state that 100k is unverified, and propose staged load tests with real MongoDB/Redis, realistic reconnect bursts, backpressure limits, simulator ownership, and observability before making a capacity claim.

## 12. Testing and verification report

| Command/check | Result | Scope and caveat |
|---|---|---|
| `npm test --prefix server` | PASS - 61/61 tests | Includes API contract, auth, scoring, prediction, chat, AI, simulator, summary and WebSocket tests. Many tests replace Mongoose methods with in-memory stubs. |
| `npm run build --prefix client` | PASS | Production Vite build completed. Does not prove browser behavior or accessibility. |
| Local `GET /api/health` | PASS | Returned `{ "status": "ok" }`. |
| Local `GET /api/matches` | PASS | `demo` existed, reported live, simulator enabled, default speed 2500 ms. |
| Local simulator cadence sample | PASS, limited | Three approximately 3-second polls showed sequence deltas `+1`, `+1`, `+2`; not a hard-bound or full-cycle test. |
| Local `GET /api/matches/demo/balls?since=<seq>` | PASS | Returned a persisted next ball in the running local service. |
| Local WebSocket close/reconnect | PASS, limited | One closed socket reconnected from its last sequence; received contiguous replay and live balls `[19268, 19269]`. Not a physical network outage test. |
| Real MongoDB test/restart | NOT VERIFIED | `MONGODB_TEST_URI` was not set; no server restart was performed. |
| Real Redis, two backend instances | NOT VERIFIED | Tests use an in-memory broker. |
| Live Gemini/Groq/OpenRouter request | NOT VERIFIED | Tests inject AI functions; no live provider request was made. |
| Frontend browser, PWA offline, microphone, screen reader, deployed link | NOT VERIFIED | Build passed; no browser/device/deployment test was performed. |
| 100,000 concurrent fans | NOT VERIFIED | No such load test exists in the evidence reviewed. |

## 13. Prioritized remediation roadmap

### P0 - Mandatory competition failures

- No confirmed missing mandatory feature was found. Do not remove the required `demo` simulator or optional product features.

### P1 - Mandatory reliability and verification gaps

1. Add a real MongoDB integration test that restarts the server and verifies persisted balls, `currentSeq`, score state and strict sequence continuation.
2. Make simulator state advancement resilient to partial write failure (for example, transaction/atomic sequencing or explicit reconciliation) and test failure injection; ensure an error cannot leave a permanently colliding sequence.
3. Add an automated client/server disconnect-reconnect test, including a dropped connection during replay, missed balls, duplicate events, page reload cursor behavior, and the expected replay/live payload contract.
4. Align replay and live ball payload fields that the frontend relies on, or explicitly define the stable required field set and test it.
5. Refresh stored chat history after a socket reconnect (or document and test an equivalent recovery path) so messages missed while disconnected become visible without changing matches.
6. Test real provider failure/timeout behavior in a controlled integration environment and verify the 3-second chat/moderation and 2-second commentary budgets under load.
7. Run a browser smoke/accessibility pass and deploy to a stable environment; verify mobile layout, loading/error/empty states, keyboard use, screen-reader labels and the public link.

### P2 - Good-to-have

1. Exercise G1 using real Redis and two backend instances; add single-simulator ownership/leader coordination and event-loss/reconnect tests.
2. Validate G2 output against stored event facts beyond JSON shape and exactly-three cardinality; test a real innings completion.

### P3 - Bonus

1. If true push notifications are desired, add a subscription and service-worker push delivery path; keep browser-only notifications clearly labeled.
2. Test installation and scorecard use after going offline after a successful online cache.
3. Test speech recognition and Ask submission on supported browsers, with a manual text fallback.

### P4 - Additional product polish

1. Label sample/static directory and demo-simulator data clearly wherever a user could mistake it for an external live feed.
2. Keep heuristic predictions identified as estimates and keep DLS disabled until verified resource tables are supplied.
3. Keep awards and match summaries sourced from recorded data; preserve the existing no-fabrication behavior.

## 14. Final recommendation

The required demo simulator is present and locally advancing; it is not a defect. Authentication/roles, API shape, predictions, chat flow, and match-fact safeguards are sufficiently implemented to explain and demonstrate. The focused local reconnect check and passing 50-client hub test are useful evidence, but they do not establish deployment-scale reliability or 100k capacity.

Before submission, prioritize the Mongo restart/sequence test, reconnect and payload parity coverage, chat history recovery, and an honest deployed browser walkthrough. Do not spend time replacing the chatbot, removing the simulator, or downgrading additional product features. Preserve the pre-existing `client/src/App.jsx` worktree change and `PROJECT_AUDIT_CHECKLIST.md`.

### Five most important next actions

1. Verify match/ball persistence and monotonically increasing sequence numbers across a real MongoDB server restart.
2. Add a repeatable WebSocket disconnect/reconnect integration test with replay/live ordering and payload parity assertions.
3. Restore chat messages missed during automatic WebSocket reconnect.
4. Run a real two-instance Redis test and designate one simulator owner before horizontal scaling.
5. Perform a deployed mobile/browser/accessibility walkthrough; do not claim 100k capacity without a staged load test.
