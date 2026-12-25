# Simulator Timing and Reliability Report

## Files changed

- `server/src/services/simulator.js`
- `server/src/services/commentary.js`
- `server/tests/simulatorTiming.test.js`
- `SIMULATOR_TIMING_REPORT.md`

## Scheduling behavior

Previously, the simulator used an interval and skipped a tick when the preceding tick was still running. The scheduler now uses a one-shot timeout anchored to a monotonic 2500 ms cadence. It schedules the next deadline independently of the current tick, skips expired deadlines without catch-up balls, and prevents overlapping critical work for a match, including during stop/restart.

The required match ID `demo` and its existing startup configuration are unchanged.

When a database operation takes longer than the target interval, the in-flight tick remains the only writer for that match. Due ticks are skipped; progression resumes at a subsequent scheduled deadline after the current operation settles. This avoids duplicate sequence generation at the cost of slower progress during delays.

## Critical and background operations

For each delivery, the simulator persists the ball, updates and saves the match state, and only then broadcasts the ball. `currentSeq` is advanced only after ball creation succeeds. If the ball is stored but the match update fails, the next tick recovers the saved `matchStateAfter`, saves it to the match, broadcasts the recovered ball, and continues with the following sequence. If a save reports an error after its write committed, the simulator reloads the match and confirms `currentSeq` before broadcasting; if it cannot confirm, it retains the persisted event for a later confirmed match read/recovery.

Commentary and post-processing run through a bounded background queue (four active tasks globally and at most 32 queued). Work is deduplicated by task key and serialized by match and task kind. Watchdogs report slow tasks; a timed-out, unresolved operation retains its slot until it settles, preventing hung work from creating unbounded concurrency. Queue-full or failed post-processing leaves its persisted pending flag available for retry. Summary generation receives its configured AI options and does not block innings transitions.

Commentary provider failures are reported as structured background events while retaining the existing template fallback. Timing records cover scheduled and actual tick times, start delay, persistence, match update, broadcast, interval between persisted balls, skipped and failed ticks. Successful timing logs are rate-limited; failures are logged with details.

## Verification performed

The new controlled-scheduler tests in `server/tests/simulatorTiming.test.js` all passed (7/7):

- Deliveries at simulated 2500, 5000, and 7500 ms; repeated starts retain one tick timer.
- Artificially delayed commentary and innings-summary generation do not prevent further balls or the transition to innings two.
- Six matches with stalled commentary remain within the four-task global concurrency limit.
- A six-second ball-write delay skips deadlines, does not overlap writes, and preserves unique sequence numbers.
- A failed ball write produces no broadcast and retries with sequence 1 when storage recovers.
- A saved ball followed by a failed match update is recovered and broadcast before sequence 2.
- A match write that commits before returning an error is verified before its ball is broadcast.

Commands run:

- `node --test server/tests/simulatorTiming.test.js` — passed, 7 tests.
- `npm test --prefix server` — passed, 77 passed and 1 skipped (78 total).
- `npm run build --prefix client` — passed.
- `node --check` on the changed JavaScript files — passed.
- `git diff --check` — passed.

The server suite's MongoDB restart integration test was skipped. No real MongoDB, Redis, AI provider, deployment, or browser timing test was performed.

## Timing limits and remaining risks

The tests use a controlled fake clock and in-memory model doubles. They verify scheduler logic, not production database latency or wall-clock performance. The 2500 ms target meets the three-second cadence under normal operation only when critical database work and event-loop scheduling finish in time. Database outages, slow persistence, lease unavailability, or severe event-loop delays can cause skipped ticks; the simulator deliberately does not emit unpersisted balls or create catch-up bursts. Therefore, a three-second delivery guarantee is **not** claimed during degraded operation.

A background operation that never settles can retain one of the four global slots indefinitely. This bounds resource growth but may delay queued optional work until the operation settles or the process restarts. Real provider/database timeout behavior was not exercised here.
