# Reliability Remediation Report

## Summary

Implemented targeted recovery and ownership safeguards while preserving the existing audit/checklist files and the pre-existing `client/src/App.jsx` score lookup change.

## Changes

- **WebSocket recovery:** the client persists the last successfully handled ball sequence per match, ignores duplicates, and reconnects without advancing its cursor after a gap or callback failure. Match selection also loads recent stored balls immediately, so the ball-by-ball panel is not empty while it waits for the next event. Ball events share a formatter across REST, replay, and live broadcast paths. Replay and outbound socket buffers are bounded.
- **Chat recovery:** chat messages are held per match. On reconnect, the client reloads stored history and merges by message ID in chronological order. History failures are visible in the chat panel.
- **Simulator persistence:** each stored ball carries the resulting match-state snapshot and durable over/innings post-processing flags. The simulator reconciles a newer persisted ball before advancing, and refuses to guess when a legacy ball has no recovery snapshot. Commentary and post-processing no longer block normal simulator ticks; pending post-processing can resume after ownership is reacquired.
- **Redis ownership:** configured Redis uses renewable, token-checked simulator leases. When Redis is configured but unavailable, simulator writes fail closed; without Redis configured, the existing single-instance behavior remains.
- **Provider checks:** mocked protocol tests verify current prompts reach Gemini, Groq, and OpenRouter, and that Gemini failures/timeouts are not turned into a successful response. Existing moderation and commentary timeout budgets are asserted.
- **MongoDB integration gate:** added a test that starts separate simulator worker processes against `MONGODB_TEST_URI` and checks persisted balls, score state, recovery snapshots, and sequence continuation. It refuses database names that do not end in `test`.

## Verification

| Check | Result |
| --- | --- |
| `npm test --prefix server` | PASS — 70 passed, 1 skipped, 0 failed |
| `node --test client/tests/realtime.test.js` | PASS — 6 passed |
| `npm run build --prefix client` | PASS |
| `git diff --check` | PASS |
| Local API smoke (`/api/health`, `/api/matches`) | PASS — HTTP 200 |
| Local simulation recovery | PASS — backend restarted; match sequence advanced from 19813 to 19847 and a new ball arrived through the Vite WebSocket proxy |
| Browser landing-page smoke at 1440px and 390px | PASS — no horizontal overflow; first keyboard tab reached the install control |
| Gated MongoDB process-restart integration test | SKIPPED — `MONGODB_TEST_URI` is not configured |

The local services responded at `http://localhost:5173/` and `http://localhost:5000/api/health`. The browser check covered the logged-out landing page only; it was not a full authenticated feature walkthrough or screen-reader audit.

## Not Verified

- The MongoDB integration test was not run against a real MongoDB instance.
- Redis lease ownership was tested with an in-memory Redis-compatible broker, not a real Redis service or two deployed backend instances.
- The local Redis URL pointed to an unavailable `localhost:6379`. For the local single-backend session only, the backend was restarted with Redis unset in that process; `.env` was not changed.
- Provider tests used mocked `fetch`; no live provider credentials or external AI requests were used. Timeout budgets were checked, not load-tested.
- No deployment, external public URL, offline/PWA test, microphone test, or full accessibility audit was performed.
