import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-ai';
delete process.env.GEMINI_API_KEY;

const { createApp } = await import('../src/app.js');
const { Match } = await import('../src/models/Match.js');
const { Ball } = await import('../src/models/Ball.js');
const { advanceMatchOnce, ensureDemoMatch, onBallSimulated } = await import(
  '../src/services/simulator.js'
);
const {
  buildTemplateCommentary,
  extractBallDataForCommentary,
  generateBallCommentary,
  resetCommentaryRateLimit,
} = await import('../src/services/commentary.js');
const {
  answerMatchQuestion,
  computeMatchFacts,
  verifyNoInventedNumbers,
} = await import('../src/services/askMatch.js');

let app;
const memoryMatches = new Map();
const memoryBalls = [];
const orig = {};
const cooldownTestBall = {
  seq: 1,
  innings: 1,
  over: 0,
  ballInOver: 1,
  isLegal: true,
  batter: 'Rohit Sharma',
  bowler: 'Mitchell Starc',
  runs: 0,
  runsOffBat: 0,
  extras: { type: 'none', runs: 0 },
  isWicket: false,
  wicket: null,
};

function mockProductionGemini(startAt) {
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  const originalApiKey = process.env.GEMINI_API_KEY;
  const originalAiProvider = process.env.AI_PROVIDER;
  let now = startAt;
  let calls = 0;

  Date.now = () => now;
  process.env.AI_PROVIDER = 'gemini';
  process.env.GEMINI_API_KEY = 'test-key';
  globalThis.fetch = async () => {
    calls += 1;
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Rohit plays it late to point.' }] } }],
      }),
    };
  };

  return {
    get calls() {
      return calls;
    },
    setTime(value) {
      now = value;
    },
    restore() {
      Date.now = originalNow;
      globalThis.fetch = originalFetch;
      if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = originalApiKey;
      if (originalAiProvider === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = originalAiProvider;
    },
  };
}

function wrapMatch(data) {
  return {
    ...data,
    scores: data.scores ? data.scores.map((s) => ({ ...s, extras: { ...s.extras } })) : [],
    markModified() {},
    async save() {
      memoryMatches.set(this.matchId, this);
      return this;
    },
    toPublicJSON() {
      return {
        id: this.matchId,
        matchId: this.matchId,
        title: this.title,
        teamA: this.teamA,
        teamB: this.teamB,
        format: this.format,
        oversLimit: this.oversLimit,
        status: this.status,
        cycleId: this.cycleId,
        currentSeq: this.currentSeq,
        innings: this.innings,
        phase: this.phase,
        target: this.target,
        statusText: this.statusText,
        scores: this.scores,
      };
    },
  };
}

before(() => {
  orig.matchFindOne = Match.findOne;
  orig.matchCreate = Match.create;
  orig.ballFind = Ball.find;
  orig.ballFindOne = Ball.findOne;
  orig.ballCreate = Ball.create;
  orig.ballUpdateOne = Ball.updateOne;

  Match.findOne = async (q) => memoryMatches.get(String(q.matchId).toLowerCase()) || null;
  Match.create = async (data) => {
    const m = wrapMatch(data);
    memoryMatches.set(m.matchId, m);
    return m;
  };

  Ball.find = (q) => {
    const filtered = memoryBalls.filter((b) => {
      if (q.matchId && b.matchId !== q.matchId) return false;
      if (q.cycleId !== undefined && b.cycleId !== q.cycleId) return false;
      if (q.seq?.$gt !== undefined && b.seq <= q.seq.$gt) return false;
      return true;
    });
    return {
      sort() {
        return {
          lean: async () => [...filtered].sort((a, b) => a.seq - b.seq),
        };
      },
    };
  };
  Ball.findOne = (q) => ({
    sort(sortBy = {}) {
      return {
        lean: async () => {
          const list = memoryBalls
            .filter((b) => {
              if (b.matchId !== q.matchId) return false;
              if (q.seq?.$gt !== undefined && b.seq <= q.seq.$gt) return false;
              if (q.postProcessingPending === true && b.postProcessingPending !== true) return false;
              return true;
            })
            .sort((a, b) => (sortBy.seq === -1 ? -1 : 1) * (a.seq - b.seq));
          return list[0] || null;
        },
      };
    },
  });
  Ball.create = async (data) => {
    const b = { ...data, createdAt: new Date() };
    memoryBalls.push(b);
    return b;
  };
  Ball.updateOne = async (filter, update) => {
    const b = memoryBalls.find((x) => x.matchId === filter.matchId && x.seq === filter.seq);
    if (b && update?.$set) Object.assign(b, update.$set);
    return { modifiedCount: b ? 1 : 0 };
  };

  app = createApp();
});

beforeEach(async () => {
  memoryMatches.clear();
  memoryBalls.length = 0;
  resetCommentaryRateLimit();
  await ensureDemoMatch();
});

after(() => {
  Match.findOne = orig.matchFindOne;
  Match.create = orig.matchCreate;
  Ball.find = orig.ballFind;
  Ball.findOne = orig.ballFindOne;
  Ball.create = orig.ballCreate;
  Ball.updateOne = orig.ballUpdateOne;
});

test('extractBallDataForCommentary includes the delivery and verified live scoreboard context', () => {
  const ballOnly = extractBallDataForCommentary({
    seq: 4,
    innings: 1,
    over: 0,
    ballInOver: 4,
    isLegal: true,
    batter: 'Rohit Sharma',
    bowler: 'Mitchell Starc',
    runs: 6,
    runsOffBat: 6,
    extras: { type: 'none', runs: 0 },
    isWicket: false,
    wicket: null,
    scoreboard: { runs: 100, wickets: 2, overs: '10.0', runRate: 10 },
  });

  assert.deepEqual(ballOnly.scoreboard, {
    runs: 100,
    wickets: 2,
    legalBalls: 0,
    overs: '10.0',
    runRate: 10,
  });
  assert.equal(ballOnly.batter, 'Rohit Sharma');
  assert.equal(ballOnly.runsOffBat, 6);
});

test('generateBallCommentary uses AI one-liner when available and falls back to template on error', async () => {
  const ball = {
    seq: 1,
    innings: 1,
    over: 0,
    ballInOver: 1,
    isLegal: true,
    batter: 'Rohit Sharma',
    bowler: 'Mitchell Starc',
    runs: 4,
    runsOffBat: 4,
    extras: { type: 'none', runs: 0 },
    isWicket: false,
    wicket: null,
  };

  let commentaryTimeout;
  const aiResult = await generateBallCommentary(ball, {
    aiFn: async ({ timeoutMs }) => {
      commentaryTimeout = timeoutMs;
      return '0.1 Rohit Sharma crunches Starc through cover for FOUR!\nExtra line ignored';
    },
  });
  assert.equal(aiResult.source, 'ai');
  assert.ok(!aiResult.commentary.includes('\n'));
  assert.equal(commentaryTimeout, 2000);

  const fallback = await generateBallCommentary(ball, {
    aiFn: async () => {
      throw new Error('429 rate limited');
    },
  });
  assert.equal(fallback.source, 'template');
  assert.equal(fallback.commentary, buildTemplateCommentary(ball));
});

test('production commentary calls share a 15-second cooldown while injected AI bypasses it', async () => {
  const provider = mockProductionGemini(100_000);
  try {
    const first = await generateBallCommentary({ ...cooldownTestBall, matchId: 'demo' });
    assert.equal(first.source, 'ai');
    assert.equal(provider.calls, 1);

    provider.setTime(100_001);
    const injected = await generateBallCommentary(
      { ...cooldownTestBall, matchId: 'demo-2' },
      { aiFn: async () => 'Injected commentary remains available.' }
    );
    assert.equal(injected.source, 'ai');

    provider.setTime(114_999);
    const cooledDown = await generateBallCommentary({ ...cooldownTestBall, matchId: 'demo-2' });
    assert.equal(cooledDown.source, 'template');
    assert.equal(cooledDown.commentary, buildTemplateCommentary(cooldownTestBall));
    assert.equal(provider.calls, 1);

    provider.setTime(115_000);
    const afterCooldown = await generateBallCommentary({
      ...cooldownTestBall,
      matchId: 'demo-2',
    });
    assert.equal(afterCooldown.source, 'ai');
    assert.equal(provider.calls, 2);
  } finally {
    provider.restore();
  }
});

test('resetCommentaryRateLimit resets the production cooldown', async () => {
  const provider = mockProductionGemini(200_000);
  try {
    assert.equal((await generateBallCommentary(cooldownTestBall)).source, 'ai');
    provider.setTime(200_001);
    assert.equal((await generateBallCommentary(cooldownTestBall)).source, 'template');
    assert.equal(provider.calls, 1);

    resetCommentaryRateLimit();
    assert.equal((await generateBallCommentary(cooldownTestBall)).source, 'ai');
    assert.equal(provider.calls, 2);
  } finally {
    provider.restore();
  }
});

test('commentary adds verified chase pressure and rejects invented wickets or boundaries', async () => {
  const ball = {
    seq: 115,
    innings: 2,
    over: 18,
    ballInOver: 1,
    isLegal: true,
    batter: 'Rohit Sharma',
    bowler: 'Mitchell Starc',
    runs: 4,
    runsOffBat: 4,
    extras: { type: 'none', runs: 0 },
    isWicket: false,
    wicket: null,
    scoreboard: { runs: 170, wickets: 7, legalBalls: 109, overs: '18.1', runRate: 9.36 },
    target: 181,
    oversLimit: 20,
    phase: 'playing',
  };

  const template = buildTemplateCommentary(ball);
  assert.match(template, /FOUR!/);
  assert.match(template, /11 needed from 11 balls/);

  const aiResult = await generateBallCommentary(ball, {
    aiFn: async () => 'WICKET! Rohit is caught, and a six changes the match!',
  });
  assert.equal(aiResult.source, 'template');
  assert.doesNotMatch(aiResult.commentary, /WICKET|caught|\bSIX\b/);
});

test('simulator emits type: "ball" first, then a separate type: "commentary" linked by seq', async () => {
  const events = [];
  const unsub = onBallSimulated((evt) => events.push(evt));

  try {
    const res = await advanceMatchOnce('demo', {
      outcome: { runsOffBat: 6, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
      commentaryAiFn: async () => '0.1 Boom! Massive six down the ground!',
    });

    assert.equal(events.length, 2);
    assert.equal(events[0].type, 'ball');
    assert.equal(events[1].type, 'commentary');
    assert.equal(events[0].seq, events[1].seq);
    assert.equal(events[1].commentary, '0.1 Boom! Massive six down the ground!');
    assert.equal(res.ball.commentary, '0.1 Boom! Massive six down the ground!');
    assert.equal(memoryBalls[0].commentary, '0.1 Boom! Massive six down the ground!');
  } finally {
    unsub();
  }
});

test('simulator persists and broadcasts the ball when production commentary is cooling down', async () => {
  const provider = mockProductionGemini(Date.now());
  const events = [];
  const unsubscribe = onBallSimulated((event) => events.push(event));

  try {
    assert.equal((await generateBallCommentary(cooldownTestBall)).source, 'ai');
    const result = await advanceMatchOnce('demo', {
      outcome: {
        runsOffBat: 0,
        extras: { type: 'none', runs: 0 },
        isWicket: false,
        wicketKind: null,
      },
    });

    assert.equal(provider.calls, 1);
    assert.equal(memoryBalls.length, 1);
    assert.equal(events[0].type, 'ball');
    assert.equal(events[0].seq, memoryBalls[0].seq);
    assert.equal(events.length, 2);
    assert.equal(events[1].type, 'commentary');
    assert.equal(memoryBalls[0].commentary, buildTemplateCommentary(memoryBalls[0]));
    assert.equal(events[1].commentary, memoryBalls[0].commentary);
    assert.equal(result.commentarySource, 'template');
  } finally {
    unsubscribe();
    provider.restore();
  }
});

test('POST /api/matches/demo/ask computes facts from stored balls and refuses unanswerable questions', async () => {
  await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 4, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
  });
  await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 6, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
  });
  await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 0, extras: { type: 'wide', runs: 1 }, isWicket: false, wicketKind: null },
  });

  const scoreRes = await request(app)
    .post('/api/matches/demo/ask')
    .send({ question: 'What is the current score and run rate?' });
  assert.equal(scoreRes.status, 200);
  assert.ok(scoreRes.body.answer.includes('11/0'));
  assert.ok(scoreRes.body.answer.includes('0.2'));

  const boundaryRes = await request(app)
    .post('/api/matches/demo/ask')
    .send({ question: 'How many fours and sixes have been hit?' });
  assert.equal(boundaryRes.status, 200);
  assert.ok(boundaryRes.body.answer.includes('1 four'));
  assert.ok(boundaryRes.body.answer.includes('1 six'));

  const extrasRes = await request(app)
    .post('/api/matches/demo/ask')
    .send({ question: 'How many extras?' });
  assert.equal(extrasRes.status, 200);
  assert.ok(extrasRes.body.answer.includes('1 extra'));

  // Unanswerable questions must be refused
  for (const unanswerable of [
    'What is the weather forecast at the stadium?',
    'Who is the third umpire?',
    'How fast was the last delivery in kmph?',
    'How many runs did MS Dhoni score?',
    'What is the capital of France?',
  ]) {
    const refused = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: unanswerable });
    assert.equal(refused.status, 200);
    assert.match(refused.body.answer, /cannot answer/i);
  }
});

test('answerMatchQuestion rejects AI output that invents numbers and falls back to exact facts', async () => {
  await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 4, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
  });

  // Check guard directly
  const guardCheck = verifyNoInventedNumbers(
    'India scored 99 runs in 12 overs.',
    { inn1: { runs: 4, overs: '0.1' } },
    'India: 4/0 in 0.1 overs.'
  );
  assert.equal(guardCheck.valid, false);
  assert.equal(guardCheck.inventedToken, '99');

  // End-to-end with hallucinating AI -> must fall back to verified factual draft (no 99!)
  const result = await answerMatchQuestion('demo', 'What is the current score?', {
    aiFn: async () => 'India are flying at 99/3 after 12 overs!',
  });
  assert.equal(result.source, 'facts');
  assert.ok(!result.answer.includes('99'));
  assert.ok(result.answer.includes('4/0'));

  const echoedQuestionNumber = await answerMatchQuestion(
    'demo',
    'What is the current score, 99?',
    { aiFn: async () => "India's score is 99 runs." }
  );
  assert.equal(echoedQuestionNumber.source, 'facts');
  assert.ok(!echoedQuestionNumber.answer.includes('99'));

  // When AI faithfully uses ONLY verified facts, source is 'ai'
  const faithful = await answerMatchQuestion('demo', 'What is the current score?', {
    aiFn: async () => 'India are currently 4/0 after 0.1 overs.',
  });
  assert.equal(faithful.source, 'ai');
  assert.ok(faithful.answer.includes('4/0'));

  // Verify computeMatchFacts calculates batter runs accurately
  const match = memoryMatches.get('demo');
  const facts = computeMatchFacts(match, memoryBalls);
  assert.equal(facts.topBatter.name, 'Rohit Sharma');
  assert.equal(facts.topBatter.runs, 4);
});

test('player statistics are validated against the named batter or bowler', () => {
  const batter = {
    name: 'Rohit Sharma',
    innings: 1,
    runs: 40,
    ballsFaced: 30,
    fours: 4,
    sixes: 2,
    strikeRate: 133.33,
  };
  const bowler = {
    name: 'Mitchell Starc',
    innings: 1,
    runsConceded: 25,
    wickets: 2,
    overs: 4,
    economy: 6.25,
  };
  const factsPayload = { batter, bowler };
  const allFacts = { batters: [batter], bowlers: [bowler] };

  assert.equal(
    verifyNoInventedNumbers(
      'Rohit Sharma scored 40 runs, while Mitchell Starc conceded 25 runs.',
      factsPayload,
      '',
      allFacts
    ).valid,
    true
  );
  assert.equal(
    verifyNoInventedNumbers(
      'Rohit Sharma scored 25 runs.',
      factsPayload,
      '',
      allFacts
    ).valid,
    false
  );
  assert.equal(
    verifyNoInventedNumbers(
      'Mitchell Starc conceded 40 runs.',
      factsPayload,
      '',
      allFacts
    ).valid,
    false
  );
  assert.equal(
    verifyNoInventedNumbers(
      'Rohit Sharma and Mitchell Starc both contributed to the match.',
      factsPayload,
      '',
      allFacts
    ).valid,
    true
  );

  const invented = verifyNoInventedNumbers(
    'Rohit Sharma scored 41 runs.',
    factsPayload,
    '',
    allFacts
  );
  assert.equal(invented.valid, false);
  assert.equal(invented.inventedToken, '41');
});

test('general cricket questions are refused without querying match data or invoking AI', async () => {
  const originalFindOne = Match.findOne;
  let aiCalled = false;
  Match.findOne = async () => {
    throw new Error('General questions must not read match data');
  };

  try {
    const result = await answerMatchQuestion('missing-match', 'What is a yorker?', {
      aiFn: async () => {
        aiCalled = true;
        return 'A yorker is a delivery aimed at the batter’s feet or the base of the stumps.';
      },
    });

    assert.equal(result.source, 'refusal');
    assert.match(result.answer, /cannot answer/i);
    assert.equal(aiCalled, false);
  } finally {
    Match.findOne = originalFindOne;
  }
});
test('mixed questions only receive answers supported by stored match facts', async () => {
  await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 4, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
  });
  let aiRequest;

  const result = await answerMatchQuestion(
    'demo',
    'Explain powerplay rules and what is the current score?',
    {
      aiFn: async (requestOptions) => {
        aiRequest = requestOptions;
        return 'The current score is 4/0 after 0.1 overs.';
      },
    }
  );

  assert.equal(result.source, 'ai');
  assert.match(result.answer, /4\/0/);
  assert.match(aiRequest.systemPrompt, /ONLY the verified facts JSON/i);
  assert.match(aiRequest.prompt, /"inn1"/);
});

test('match follow-ups use prior question context while preserving database errors', async () => {
  await advanceMatchOnce('demo', {
    outcome: { runsOffBat: 4, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null },
  });

  const followUp = await answerMatchQuestion('demo', 'Why is that important?', {
    history: [{ question: 'What is the current score?', answer: 'The score is 4/0.' }],
    aiFn: async () => 'That score gives the batting side a positive start at 4/0.',
  });
  assert.equal(followUp.source, 'ai');
  assert.match(followUp.answer, /4\/0/);

  const originalFindOne = Match.findOne;
  Match.findOne = async () => {
    throw new Error('database unavailable');
  };
  try {
    await assert.rejects(
      answerMatchQuestion('demo', 'What is the current score?'),
      /database unavailable/
    );
  } finally {
    Match.findOne = originalFindOne;
  }
});

test('multi-innings player stats preserve innings-specific validation and scored-off-balls phrasing', () => {
  const inn1Batter = {
    name: 'Rohit Sharma',
    innings: 1,
    runs: 50,
    ballsFaced: 32,
    fours: 6,
    sixes: 2,
    strikeRate: 156.25,
  };
  const inn2Batter = {
    name: 'Rohit Sharma',
    innings: 2,
    runs: 25,
    ballsFaced: 18,
    fours: 3,
    sixes: 1,
    strikeRate: 138.89,
  };
  const allFacts = { batters: [inn1Batter, inn2Batter], bowlers: [] };

  // Valid multi-innings claims + "scored 50 off 32 balls" phrasing
  assert.equal(
    verifyNoInventedNumbers(
      'Rohit Sharma scored 50 off 32 balls in the 1st innings, and 25 runs in the 2nd innings.',
      { batter: inn1Batter },
      '',
      allFacts
    ).valid,
    true
  );

  // Cross-innings misattribution (1st innings runs claimed for 2nd innings) must fail
  assert.equal(
    verifyNoInventedNumbers(
      'Rohit Sharma scored 50 runs in the 2nd innings.',
      { batter: inn1Batter },
      '',
      allFacts
    ).valid,
    false
  );

  // Swapped "scored 32 off 32 balls" (ballsFaced used as runs) must fail
  assert.equal(
    verifyNoInventedNumbers(
      'Rohit Sharma scored 32 off 32 balls.',
      { batter: inn1Batter },
      '',
      allFacts
    ).valid,
    false
  );
});
