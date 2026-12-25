import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Ball } from '../src/models/Ball.js';
import { InningsSummary } from '../src/models/InningsSummary.js';
import { Match } from '../src/models/Match.js';
import { Prediction } from '../src/models/Prediction.js';
import {
  ensureDemoMatch,
  onBallSimulated,
  startSimulatorLoop,
  stopSimulatorLoop,
} from '../src/services/simulator.js';

class FakeScheduler {
  nowMs = 0;
  nextId = 1;
  timers = new Map();
  intervals = new Map();

  now = () => this.nowMs;

  setTimeout = (callback, delayMs) => {
    const id = this.nextId++;
    this.timers.set(id, { callback, at: this.nowMs + Math.max(0, delayMs) });
    return id;
  };

  clearTimeout = (id) => {
    this.timers.delete(id);
  };

  setInterval = (callback, delayMs) => {
    const id = this.nextId++;
    this.intervals.set(id, { callback, delayMs });
    return id;
  };

  clearInterval = (id) => {
    this.intervals.delete(id);
  };

  async advanceBy(durationMs) {
    const target = this.nowMs + durationMs;
    while (true) {
      const due = [...this.timers.entries()]
        .filter(([, timer]) => timer.at <= target)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [id, timer] = due;
      this.timers.delete(id);
      this.nowMs = timer.at;
      timer.callback();
      await flushAsyncWork();
    }
    this.nowMs = target;
    await flushAsyncWork();
  }
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function flushAsyncWork() {
  for (let i = 0; i < 8; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

const matches = new Map();
const balls = [];
const originals = {};
let failNextBallCreate = false;
let failNextMatchSave = false;
let failAfterNextMatchSave = false;
let ballCreateDelayMs = 0;
let scheduler;

function copy(value) {
  return structuredClone(value);
}

function matchSnapshot(match) {
  return copy(
    Object.fromEntries(
      Object.entries(match).filter(
        ([key]) => !['save', 'markModified', 'toPublicJSON'].includes(key)
      )
    )
  );
}

function wrapMatch(data) {
  const match = copy(data);
  match.markModified = () => {};
  match.save = async () => {
    if (failNextMatchSave) {
      failNextMatchSave = false;
      throw new Error('injected match save failure');
    }
    matches.set(match.matchId, matchSnapshot(match));
    if (failAfterNextMatchSave) {
      failAfterNextMatchSave = false;
      throw new Error('injected response loss after match save');
    }
    return match;
  };
  match.toPublicJSON = () => ({
    matchId: match.matchId,
    currentSeq: match.currentSeq,
    cycleId: match.cycleId,
    innings: match.innings,
    phase: match.phase,
    status: match.status,
    statusText: match.statusText,
    simulatorEnabled: match.simulatorEnabled,
    scores: match.scores,
  });
  return match;
}

before(() => {
  originals.matchFindOne = Match.findOne;
  originals.matchCreate = Match.create;
  originals.ballFindOne = Ball.findOne;
  originals.ballFind = Ball.find;
  originals.ballCreate = Ball.create;
  originals.ballUpdateOne = Ball.updateOne;
  originals.predictionFind = Prediction.find;
  originals.summaryFindOneAndUpdate = InningsSummary.findOneAndUpdate;

  Match.findOne = async ({ matchId }) => {
    const stored = matches.get(matchId);
    return stored ? wrapMatch(stored) : null;
  };
  Match.create = async (data) => {
    const match = wrapMatch(data);
    matches.set(match.matchId, matchSnapshot(match));
    return match;
  };
  Ball.findOne = (query) => ({
    sort(sortBy = {}) {
      return {
        lean: async () => {
          const found = balls
            .filter((ball) => {
              if (ball.matchId !== query.matchId) return false;
              if (query.seq?.$gt !== undefined && ball.seq <= query.seq.$gt) return false;
              if (
                query.postProcessingPending === true &&
                ball.postProcessingPending !== true
              ) {
                return false;
              }
              return true;
            })
            .sort((a, b) => (sortBy.seq === -1 ? b.seq - a.seq : a.seq - b.seq))[0];
          return found ? copy(found) : null;
        },
      };
    },
  });
  Ball.find = (query) => {
    const filtered = balls.filter((ball) =>
      Object.entries(query).every(([key, value]) => ball[key] === value)
    );
    return {
      sort() {
        return { lean: async () => copy(filtered.sort((a, b) => a.seq - b.seq)) };
      },
      lean: async () => copy(filtered),
    };
  };
  Ball.create = async (data) => {
    if (ballCreateDelayMs) {
      await new Promise((resolve) => scheduler.setTimeout(resolve, ballCreateDelayMs));
    }
    if (failNextBallCreate) {
      failNextBallCreate = false;
      throw new Error('injected ball create failure');
    }
    const ball = { ...copy(data), createdAt: new Date() };
    balls.push(ball);
    return ball;
  };
  Ball.updateOne = async (filter, update) => {
    const found = balls.find(
      (ball) => ball.matchId === filter.matchId && ball.seq === filter.seq
    );
    if (found && update.$set) Object.assign(found, update.$set);
    return { matchedCount: found ? 1 : 0 };
  };
  Prediction.find = async () => [];
  InningsSummary.findOneAndUpdate = async (filter, update) => ({
    ...update,
    _id: `${filter.matchId}-${filter.cycleId}-${filter.innings}`,
  });
});

beforeEach(async () => {
  await stopSimulatorLoop('demo');
  matches.clear();
  balls.length = 0;
  failNextBallCreate = false;
  failNextMatchSave = false;
  failAfterNextMatchSave = false;
  ballCreateDelayMs = 0;
  scheduler = new FakeScheduler();
  await ensureDemoMatch('demo');
});

after(async () => {
  await stopSimulatorLoop('demo');
  Match.findOne = originals.matchFindOne;
  Match.create = originals.matchCreate;
  Ball.findOne = originals.ballFindOne;
  Ball.find = originals.ballFind;
  Ball.create = originals.ballCreate;
  Ball.updateOne = originals.ballUpdateOne;
  Prediction.find = originals.predictionFind;
  InningsSummary.findOneAndUpdate = originals.summaryFindOneAndUpdate;
});

test('fixed-rate loop generates balls at 2500 ms and repeated starts do not add timers', async () => {
  const persistedAt = [];
  const unsubscribe = onBallSimulated((event) => {
    if (event.type === 'ball') persistedAt.push(scheduler.now());
  });
  try {
    startSimulatorLoop('demo', 2500, { scheduler });
    startSimulatorLoop('demo', 2500, { scheduler });
    assert.equal(scheduler.timers.size, 1);

    await scheduler.advanceBy(7500);
    assert.deepEqual(persistedAt, [2500, 5000, 7500]);
    assert.deepEqual(balls.map((ball) => ball.seq), [1, 2, 3]);
    assert.equal(scheduler.timers.size, 1);
  } finally {
    unsubscribe();
    await stopSimulatorLoop('demo');
  }
});

test('slow commentary and innings summary do not block ball or innings progression', async () => {
  const commentaryGate = deferred();
  const summaryGate = deferred();
  let commentaryCalls = 0;
  let summaryCalls = 0;
  const options = {
    scheduler,
    outcome: { runsOffBat: 0, extras: { type: 'none', runs: 0 }, isWicket: false },
    commentaryAiFn: async () => {
      commentaryCalls += 1;
      await commentaryGate.promise;
      return 'A grounded match update.';
    },
    summaryAiFn: async () => {
      summaryCalls += 1;
      await summaryGate.promise;
      return '{"summary":"Recorded innings summary.","highlights":["One","Two","Three"]}';
    },
  };

  try {
    const match = await Match.findOne({ matchId: 'demo' });
    match.oversLimit = 1;
    await match.save();
    startSimulatorLoop('demo', 2500, options);
    await scheduler.advanceBy(2500);
    assert.equal(commentaryCalls, 1);

    await scheduler.advanceBy(12500);
    assert.equal(balls.length, 6);
    assert.equal(matches.get('demo').phase, 'innings_break');
    assert.equal(summaryCalls, 1);

    await scheduler.advanceBy(5000);
    assert.equal(matches.get('demo').innings, 2);
    assert.equal(balls.at(-1).seq, 8);
    assert.ok(balls.every((ball, index) => ball.seq === index + 1));
    assert.equal(commentaryCalls, 1);
  } finally {
    commentaryGate.resolve();
    summaryGate.resolve();
    await flushAsyncWork();
    await stopSimulatorLoop('demo');
  }
});

test('background work stays within its global concurrency bound', async () => {
  const gate = deferred();
  const matchIds = Array.from({ length: 6 }, (_, index) => `timing-${index}`);
  const baseMatch = matches.get('demo');
  for (const matchId of matchIds) {
    matches.set(matchId, { ...copy(baseMatch), matchId });
  }

  let aiCalls = 0;
  let maxActiveCommentary = 0;
  const options = {
    scheduler,
    outcome: { runsOffBat: 0, extras: { type: 'none', runs: 0 }, isWicket: false },
    commentaryAiFn: async () => {
      aiCalls += 1;
      await gate.promise;
      return 'A grounded match update.';
    },
    onBackgroundMetrics: (record) => {
      if (record.kind === 'commentary' && record.state === 'started') {
        maxActiveCommentary = Math.max(maxActiveCommentary, record.active);
      }
    },
  };

  try {
    for (const matchId of matchIds) startSimulatorLoop(matchId, 2500, options);
    await scheduler.advanceBy(2500);
    assert.equal(balls.length, matchIds.length);
    assert.ok(aiCalls > 0 && aiCalls <= 4);
    assert.ok(maxActiveCommentary <= 4);
  } finally {
    gate.resolve();
    await flushAsyncWork();
    await Promise.all(matchIds.map((matchId) => stopSimulatorLoop(matchId)));
  }
});

test('slow ball persistence skips deadlines without overlap or duplicate sequences', async () => {
  let activeCreates = 0;
  let maxActiveCreates = 0;
  const originalCreate = Ball.create;
  Ball.create = async (...args) => {
    activeCreates += 1;
    maxActiveCreates = Math.max(maxActiveCreates, activeCreates);
    try {
      return await originalCreate(...args);
    } finally {
      activeCreates -= 1;
    }
  };
  ballCreateDelayMs = 6000;
  try {
    startSimulatorLoop('demo', 2500, { scheduler });
    await scheduler.advanceBy(8500);
    assert.deepEqual(balls.map((ball) => ball.seq), [1]);
    assert.equal(maxActiveCreates, 1);

    await scheduler.advanceBy(7500);
    assert.deepEqual(balls.map((ball) => ball.seq), [1, 2]);
    assert.equal(maxActiveCreates, 1);
  } finally {
    Ball.create = originalCreate;
    await stopSimulatorLoop('demo');
  }
});

test('database failures do not broadcast unpersisted balls and retry with the same sequence', async () => {
  const emittedSequences = [];
  const unsubscribe = onBallSimulated((event) => {
    if (event.type === 'ball') emittedSequences.push(event.seq);
  });
  failNextBallCreate = true;
  try {
    startSimulatorLoop('demo', 2500, { scheduler });
    await scheduler.advanceBy(2500);
    assert.deepEqual(emittedSequences, []);
    assert.equal(matches.get('demo').currentSeq, 0);

    await scheduler.advanceBy(2500);
    assert.deepEqual(balls.map((ball) => ball.seq), [1]);
    assert.deepEqual(emittedSequences, [1]);
  } finally {
    unsubscribe();
    await stopSimulatorLoop('demo');
  }
});

test('persisted ball is recovered and broadcast after a failed match update', async () => {
  const emittedSequences = [];
  const unsubscribe = onBallSimulated((event) => {
    if (event.type === 'ball') emittedSequences.push(event.seq);
  });
  failNextMatchSave = true;
  try {
    startSimulatorLoop('demo', 2500, { scheduler });
    await scheduler.advanceBy(2500);
    assert.deepEqual(balls.map((ball) => ball.seq), [1]);
    assert.deepEqual(emittedSequences, []);
    assert.equal(matches.get('demo').currentSeq, 0);

    await scheduler.advanceBy(2500);
    assert.deepEqual(balls.map((ball) => ball.seq), [1, 2]);
    assert.deepEqual(emittedSequences, [1, 2]);
    assert.equal(matches.get('demo').currentSeq, 2);
  } finally {
    unsubscribe();
    await stopSimulatorLoop('demo');
  }
});

test('match write committed before an error is verified before broadcasting', async () => {
  const emittedSequences = [];
  const unsubscribe = onBallSimulated((event) => {
    if (event.type === 'ball') emittedSequences.push(event.seq);
  });
  failAfterNextMatchSave = true;
  try {
    startSimulatorLoop('demo', 2500, {
      scheduler,
      outcome: { runsOffBat: 0, extras: { type: 'none', runs: 0 }, isWicket: false },
    });
    await scheduler.advanceBy(2500);

    assert.deepEqual(balls.map((ball) => ball.seq), [1]);
    assert.deepEqual(emittedSequences, [1]);
    assert.equal(matches.get('demo').currentSeq, 1);
  } finally {
    unsubscribe();
    await stopSimulatorLoop('demo');
  }
});
