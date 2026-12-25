# Simulator Timing: Independent Second Audit

## Executive verdict: PARTIAL

The recurring scheduler is genuinely monotonic and fixed-rate, and its ordinary single-process path avoids timer-driven overlap and catch-up bursts. Ball persistence precedes broadcast, the ball document carries a recoverable state snapshot, and the declared unique `(matchId, seq)` index is an important duplicate safeguard.

This is not yet evidence that the three-second competition requirement is met against real MongoDB or under normal deployed latency. More importantly, ownership is not a database fencing mechanism: the no-Redis path grants every process a successful no-op lease, lease loss can race an already-started Match write, and manual delivery requests bypass the timer's in-process single-flight guard. Shutdown also does not drain an active tick. These make multi-instance and lifecycle safety conditional rather than established.

**Proceeding assessment:** reasonable for a controlled, single-instance demo with the default 2500 ms setting and a healthy database; **not safe to claim multi-instance write safety or verified three-second production timing** until the HIGH findings and integration-test gaps below are addressed.

This audit inspected source and tests; it did not modify application files or rerun tests, MongoDB, Redis, or provider services.

## Findings

### HIGH — Simulator leases do not fence MongoDB writes

**References:** [`startSimulatorLoop`](./server/src/services/simulator.js#L1013), tick lease checks in [`runTick`](./server/src/services/simulator.js#L1105), post-ball ownership check and Match write in [`advanceMatchOnceWithLease`](./server/src/services/simulator.js#L925); Redis lease acquisition/renewal in [`acquireLease`](./server/src/config/redis.js#L101); Match schema in [`Match.js`](./server/src/models/Match.js#L71).

Redis leases use a 30-second TTL and token-checked renewal. The simulator checks ownership before advancing and after `Ball.create`, but Match persistence is an ordinary document `save()` with no lease token, conditional `currentSeq` compare-and-swap, or schema optimistic concurrency. If an owner loses its lease while a Match save is already in flight, that old write can still commit after a new owner has acquired the lease and advanced the match. The unique Ball index protects duplicate ball keys, but it does not fence stale Match writes.

**Reproduction:** delay owner A's Match save beyond the 30-second lease TTL after its post-ball ownership check. Let owner B acquire the lease, recover/advance the match, and save a later sequence. Then let A's stale save commit. The resulting Match state can regress temporarily and require another reconciliation; event ordering and score-state consistency are not proven during this race.

**Recommended fix:** use a fencing generation or atomic update conditioned on the expected prior `currentSeq` and current owner generation; reject stale writes. Add a real two-process MongoDB/Redis race test with delayed writes and lease expiry.

### HIGH — No Redis URL means there is no cross-process lease

**References:** startup always installs the lease provider in [`index.js`](./server/src/index.js#L24); no-URL lease behavior in [`acquireLease`](./server/src/config/redis.js#L105); Ball uniqueness in [`Ball.js`](./server/src/models/Ball.js#L138).

When `REDIS_URL` is absent, `acquireLease` returns a lease whose `renew()` always returns `true`. This supports the documented single-instance mode, but it is not an exclusive lease: every process receives one. If more than one server is started against the same MongoDB without Redis, both simulators can attempt the same match. The unique Ball index may reject one same-sequence insert, but it does not establish ownership or prevent stale state writes.

**Reproduction:** start two server processes using the same MongoDB and no `REDIS_URL`. Both start the `demo` loop and independently report successful lease renewals.

**Recommended fix:** fail closed or explicitly enforce single-instance deployment when Redis is absent; do not represent a no-op lease as multi-instance ownership. Test the no-Redis behavior as well as the Redis-backed path.

### MEDIUM — Manual delivery paths bypass the timer single-flight guard

**References:** [`activeTickMatches` and `runTick`](./server/src/services/simulator.js#L1103); exported [`advanceMatchOnce`](./server/src/services/simulator.js#L655); admin route's immediate step path in [`matches.js`](./server/src/routes/matches.js#L244); same-instance lease reuse in [`acquireLease`](./server/src/config/redis.js#L113).

`activeTickMatches` protects recurring timer ticks only. The route's immediate `advanceMatchOnce` path does not acquire that guard. When Redis is configured, same-process `acquireLease` can return the already-owned lease object; that is ownership reuse, not mutual exclusion between the loop tick and manual request. Concurrent requests for the same sequence will generally collide at the unique index, but a request that reads after the loop save can generate an extra ball immediately rather than at the scheduled cadence.

**Reproduction:** while the `demo` loop is active, issue the admin simulation request that falls through to “step forward by one ball”; overlap it with a scheduled tick or issue it just after a tick. Observe competing reads/writes or a manually advanced sequence outside the timer cadence.

**Recommended fix:** serialize all delivery advancement for a match, including admin/manual requests, through one shared per-match critical section; define whether manual stepping is allowed while the loop is active.

### MEDIUM — Configurable speed can exceed the competition cadence

**References:** [`DEFAULT_INTERVAL_MS`](./server/src/services/simulator.js#L19), startup interval selection in [`index.js`](./server/src/index.js#L38), admin speed validation in [`matches.js`](./server/src/routes/matches.js#L173), and persisted [`simulationSpeedMs`](./server/src/models/Match.js#L106).

The default target is 2500 ms, but `demo` resumes using its persisted `simulationSpeedMs`, and the admin route permits speeds up to 10,000 ms. The scheduler accepts these values. Therefore “demo always targets 2500 ms” is not an invariant of the application.

**Reproduction:** set the `demo` speed to 4000 ms using the admin speed action, restart the server, and observe startup resuming with that persisted value.

**Recommended fix:** if the competition requires the exact `demo` match to remain below three seconds, enforce a maximum of 3000 ms (preferably retain 2500 ms) for that match and validate startup configuration.

### MEDIUM — Redis configured but unavailable at startup stalls simulation

**References:** startup logs “single-instance mode” after a failed Redis connection in [`index.js`](./server/src/index.js#L30); Redis has `reconnectStrategy: false` in [`createRedisPubSub`](./server/src/config/redis.js#L41); configured-but-disconnected `acquireLease` returns `null` in [`acquireLease`](./server/src/config/redis.js#L112); failed acquisition skips a tick in [`ensureLease`](./server/src/services/simulator.js#L1055).

If `REDIS_URL` is configured but Redis is unavailable during startup, the server still starts the loops, but lease acquisition returns `null` and each tick is skipped. Because reconnect is disabled, there is no in-process recovery path after that connection failure. The startup log suggests single-instance fallback, but that fallback exists only when `REDIS_URL` is absent.

**Reproduction:** configure `REDIS_URL` to an unreachable endpoint, start the server, then restore Redis without restarting the server. The loops have no connected Redis client from which to acquire a lease.

**Recommended fix:** choose and implement an explicit policy: either fail startup when configured Redis is required, or safely enter a verified single-instance mode; alternatively implement and test Redis reconnection and lease reacquisition.

### MEDIUM — Shutdown stops timers but does not drain active critical work

**References:** [`stopSimulatorLoop`](./server/src/services/simulator.js#L1187), [`stopAllSimulators`](./server/src/services/simulator.js#L1226), and the shutdown sequence in [`index.js`](./server/src/index.js#L72).

`stopSimulatorLoop` clears scheduled timers and releases the lease but does not await `state.runningTick` or active background tasks. `stopAllSimulators` awaits only those stop calls. The server then closes Redis and WebSockets, disconnects MongoDB, and calls `process.exit(0)`. A tick can therefore be interrupted during Ball/Match persistence, or finish persistence after simulator event listeners have been removed.

The persisted `matchStateAfter` and startup `ensureDemoMatch` reconciliation make the common “Ball saved, Match not updated” restart case recoverable. That is useful mitigation, but it is not a drain guarantee; optional queued commentary is canceled, and active optional work may be terminated.

**Reproduction:** delay `Ball.create` or `Match.save`, send SIGTERM while the tick is awaiting it, and observe shutdown proceeding without waiting for the tick promise to settle. Restart and inspect Ball/Match recovery and replay.

**Recommended fix:** stop scheduling, wait for critical ticks to settle (with a bounded shutdown deadline), then disconnect MongoDB. Keep optional work recoverable through durable pending state.

### MEDIUM — A truly stalled background promise can permanently consume a slot

**References:** [`pumpBackgroundQueue`](./server/src/services/simulator.js#L145), the watchdog and cleanup path in that function, task scheduling in [`scheduleCommentary`](./server/src/services/simulator.js#L402) and [`schedulePostProcessing`](./server/src/services/simulator.js#L491).

The 10/30-second watchdog only logs `timed_out`; it neither aborts the task nor frees the slot. `activeBackgroundTasks`, the per-match active set, and task key are released only in the promise's `finally`. This is a sound bound against unbounded concurrency, but four permanently unresolved tasks can occupy all four slots indefinitely. A stalled post-processing task also retains its key and can leave `postProcessingPending` set without retry.

Built-in AI providers pass AbortController timeouts (commentary 2 seconds; summary 4 seconds), reducing the likelihood for those specific calls. This does not bound arbitrary stalled database operations or injected task functions.

**Reproduction:** run four matches with non-settling commentary or post-processing functions, advance beyond their watchdogs, and enqueue further tasks. The watchdog logs timeouts, but the active count stays at four and the queue cannot progress.

**Recommended fix:** propagate cancellable deadlines where possible, especially to database/provider work; expose stalled-task state and define an operational recovery policy. Do not free a slot while uncancelled underlying work is still running unless duplicate concurrent work is safe.

### LOW — Summary provider failures are silently converted to success-shaped fallback

**References:** [`generateAndSaveInningsSummary`](./server/src/services/inningsSummary.js#L83), specifically the provider catch/fallback at lines 126–127; background task error logging in [`reportBackgroundTask`](./server/src/services/simulator.js#L91).

The summary service catches AI errors without logging or an error callback, then stores the deterministic template summary. If that succeeds, post-processing clears `postProcessingPending`. Innings transition remains independent and the fallback is grounded, so this is not a scoring blocker; however operators cannot distinguish a provider failure from a successful template result using failure logs.

**Reproduction:** force the summary provider to reject or time out during an innings end. The template is saved and the pending flag is cleared, with no provider-failure log from the summary service.

**Recommended fix:** report provider fallback as a structured, non-fatal background event while preserving the template fallback.

## Area-by-area assessment

### A. Scheduler correctness

- **Verified in source:** `systemScheduler.now()` uses `performance.now()`. `startSimulatorLoop` schedules a one-shot timeout; `onScheduledTick` advances the previous monotonic deadline, counts missed deadlines, and schedules the next timer before starting the current tick. It skips overdue deadlines without catch-up bursts. `activeTickMatches` blocks overlapping recurring ticks by match, including while a previous tick survives a stop/restart.
- **Limit:** this lock is not shared with manual advancement or other processes; see findings above.
- **Not verified by current fake-clock test:** delayed event-loop callback execution. The test scheduler executes each due callback at its exact scheduled timestamp, so it does not prove how the code behaves when the callback itself wakes several intervals late.

### B. Delivery consistency

- Ball creation is awaited before Match save and broadcast. `currentSeq` is assigned after `Ball.create` succeeds; `Ball.matchStateAfter` is captured in the Ball.
- If a Match save fails before its state is durable, the next invocation can recover the Ball with `reconcileMatchState`; the unique `(matchId, seq)` index is declared in `Ball.js`. If a save reports an error after commit, the code reloads Match and confirms `currentSeq`; if that read fails, the in-memory pending broadcast can be emitted after later state confirmation.
- The unique index only protects the database if it is actually present. The new timing tests mock `Ball.create` and do not verify MongoDB index creation or duplicate-key behavior.
- The WebSocket path buffers live events during replay and deduplicates by sequence; clients reconnecting with a prior cursor can replay stored Balls. Cross-instance Redis publication is best-effort: [`publishEvent`](./server/src/services/eventBus.js#L23) does not retry a `false` result from [`publish`](./server/src/config/redis.js#L85). Thus a remote instance's already-connected clients can miss a live event until they reconnect, even though the Ball remains replayable.
- `applyDeliveryToScore`, `isLegalDelivery`, `getOverAndBall`, and `shouldEndInnings` apply run/extras totals, legal-ball counting, wickets, and innings endings. This audit found no arithmetic defect in those helpers, but the timing tests do not exercise varied wicket/illegal-ball transitions under persistence failure.

### C. Background processing

- Commentary and summaries are scheduled after the persisted ball broadcast; they are not awaited by recurring tick progression.
- `pumpBackgroundQueue` enforces four active tasks globally and `enqueueBackgroundTask` caps queued work at 32. Task keys deduplicate queued/active work, commentary sequences are monotonically guarded per match, and post-processing uses one task key per match.
- Post-processing clears a ball's pending flag only after work succeeds; on a rejection, the task logs and the pending flag remains available for a later queue run. Queue saturation also leaves it pending.
- Watchdogs are observability timeouts, not cancellation deadlines. A permanently unresolved task can starve optional work, as detailed above.
- Summary provider rejection falls back silently; commentary provider rejection is surfaced through `onAiError` and uses the existing template.

### D. Real-world failure scenarios

| Scenario | Source-derived behavior | Verification limit |
|---|---|---|
| MongoDB unavailable during Ball creation | Tick fails before broadcast; next scheduled tick retries from persisted Match state. | New test mocks one failed Ball create; no real outage. |
| MongoDB recovers after several missed ticks | No catch-up burst; a later scheduled tick attempts one new delivery. | Multi-tick outage/recovery not tested. |
| Process stops during persistence | Shutdown does not wait for the active tick. If Ball was saved, `matchStateAfter` supports startup reconciliation; if not, Match remains unchanged. | No SIGTERM-during-write test. |
| Restart after Ball save / Match failure | `ensureDemoMatch` reconciles Ball state on startup; WebSocket replay can provide persisted balls to reconnecting clients. | Existing Mongo integration test is skipped unless `MONGODB_TEST_URI` is configured; it tests normal restart, not injected partial failure. |
| Match update succeeds but returns error | Immediate Match reload confirms `currentSeq`; otherwise the event is retained in process memory for later confirmation. | The new test models “write then throw” in memory; no real ambiguous Mongo response test. |
| Commentary provider never responds | Built-in providers have abort timeouts; a never-settling task still holds its queue slot after the simulator watchdog fires. | Test gates are explicitly released; permanent stall is not tested. |
| Summary provider fails during innings transition | Summary helper uses a deterministic template fallback; if its database upsert succeeds, processing clears the pending flag. | No provider-failure assertion; fallback failure is silent. |
| Multiple instances process a match | Connected Redis uses `SET NX PX` and token-checked renewal; no URL gives a no-op lease, and lease ownership does not fence a Mongo save already in flight. | Redis tests exercise mocked acquisition/release only, not multi-process write races. |

### E. Test quality and missing tests

The seven tests in [`simulatorTiming.test.js`](./server/tests/simulatorTiming.test.js#L228) cover the core fake-clock happy cadence, slow optional work, one slow Ball write, a one-time Ball-create error, a Match-save failure, an ambiguous “write then throw” mock, and a four-task concurrency ceiling. They are useful focused tests but not end-to-end persistence verification.

Missing or insufficient coverage:

1. A deliberately late timer callback that jumps the fake monotonic clock over multiple deadlines; assert one delivery, missed-deadline count, and a future next deadline.
2. More than 36 simultaneous background tasks; verify the 32-item queue cap, queue-full behavior, and eventual retry of `postProcessingPending`.
3. A task that never settles; assert watchdog behavior, slot exhaustion, and recovery/operational response.
4. Real MongoDB unique-index enforcement and failure injection between `Ball.create` and `Match.save`.
5. A separate-process restart after the injected partial write, followed by verifying recovered score, sequence, and WebSocket replay.
6. Lease expiry/loss during a delayed Match save, two real simulator processes, Redis outage/reconnect, and no-Redis multi-instance behavior.
7. SIGTERM while a critical write is active, including confirmation that database disconnect waits or the recovery path completes.
8. Manual step racing a scheduled tick.
9. Wicket/illegal-delivery and innings-transition persistence/recovery cases.
10. An actual wall-clock run against the intended MongoDB/Redis deployment measuring persisted-ball intervals under representative normal load.

`mongodb.integration.test.js` is conditional on `MONGODB_TEST_URI` and skips otherwise. It covers an ordinary two-process sequence restart, not the partial-write and lease races above. The timing tests' fake scheduler services deadlines at their exact times and is not a substitute for wall-clock or infrastructure validation.

### F. Competition requirement

**Source-level result:** with the default 2500 ms interval, healthy lease acquisition, and each critical tick completing before the next due time, the scheduler targets a delivery every 2500 ms. Optional AI and summary work do not hold that tick. When a critical operation overlaps the next deadline, the implementation deliberately skips that deadline rather than generating a second ball.

**Verified result:** only exact 2500 ms spacing in a deterministic fake scheduler. No actual MongoDB timing or deployment measurement was performed. Persisted `simulationSpeedMs` and admin speed changes can select intervals above 3000 ms.

**Verdict on requirement:** **PARTIAL, not proven.** It is reasonable to expect the target under normal infrastructure if `demo` is configured at 2500 ms and MongoDB/lease/event-loop work completes within the interval. The code cannot and does not guarantee a ball every three seconds during outages, slow database operations, lease loss, or event-loop stalls.
