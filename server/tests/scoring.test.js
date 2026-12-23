import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDeliveryToScore,
  calculateRunRate,
  createInitialInningsScore,
  formatOvers,
  getOverAndBall,
  isLegalDelivery,
  shouldEndInnings,
} from '../src/services/scoring.js';

test('isLegalDelivery treats wides and no-balls as illegal', () => {
  assert.equal(isLegalDelivery('none'), true);
  assert.equal(isLegalDelivery('bye'), true);
  assert.equal(isLegalDelivery('legbye'), true);
  assert.equal(isLegalDelivery('wide'), false);
  assert.equal(isLegalDelivery('noball'), false);
});

test('formatOvers formats legal ball counts correctly', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(7), '1.1');
  assert.equal(formatOvers(120), '20.0');
});

test('calculateRunRate handles 0 balls and standard rates', () => {
  assert.equal(calculateRunRate(10, 0), 0);
  assert.equal(calculateRunRate(12, 6), 12);
  assert.equal(calculateRunRate(9, 12), 4.5);
  assert.equal(calculateRunRate(55, 36), 9.17);
});

test('applyDeliveryToScore handles wides, no-balls, boundaries and wickets accurately', () => {
  let score = createInitialInningsScore(1, 'IND', 'AUS');

  // Wide: +1 run, 0 legal balls
  score = applyDeliveryToScore(score, {
    runsOffBat: 0,
    extras: { type: 'wide', runs: 1 },
    isWicket: false,
  });
  assert.equal(score.runs, 1);
  assert.equal(score.legalBalls, 0);
  assert.equal(score.overs, '0.0');
  assert.equal(score.extras.wides, 1);

  // No-ball + 4 off bat: +5 runs, 0 legal balls
  score = applyDeliveryToScore(score, {
    runsOffBat: 4,
    extras: { type: 'noball', runs: 1 },
    isWicket: false,
  });
  assert.equal(score.runs, 6);
  assert.equal(score.legalBalls, 0);
  assert.equal(score.overs, '0.0');
  assert.equal(score.extras.noBalls, 1);

  // Legal 6: +6 runs, 1 legal ball, RR = 72.00
  score = applyDeliveryToScore(score, {
    runsOffBat: 6,
    extras: { type: 'none', runs: 0 },
    isWicket: false,
  });
  assert.equal(score.runs, 12);
  assert.equal(score.legalBalls, 1);
  assert.equal(score.overs, '0.1');
  assert.equal(score.runRate, 72);

  // Legal wicket: +0 runs, 1 wicket, 2 legal balls
  score = applyDeliveryToScore(score, {
    runsOffBat: 0,
    extras: { type: 'none', runs: 0 },
    isWicket: true,
  });
  assert.equal(score.runs, 12);
  assert.equal(score.wickets, 1);
  assert.equal(score.legalBalls, 2);
  assert.equal(score.overs, '0.2');
  assert.equal(score.runRate, 36);
});

test('getOverAndBall keeps ballInOver unchanged on illegal deliveries', () => {
  assert.deepEqual(getOverAndBall(0, true), { over: 0, ballInOver: 1 });
  assert.deepEqual(getOverAndBall(1, false), { over: 0, ballInOver: 1 });
  assert.deepEqual(getOverAndBall(6, true), { over: 1, ballInOver: 1 });
});

test('shouldEndInnings detects all out, overs complete, and target chased', () => {
  assert.deepEqual(shouldEndInnings({ wickets: 10, legalBalls: 30, runs: 80 }, 20, null), {
    ended: true,
    reason: 'all_out',
  });
  assert.deepEqual(shouldEndInnings({ wickets: 3, legalBalls: 120, runs: 150 }, 20, null), {
    ended: true,
    reason: 'overs_complete',
  });
  assert.deepEqual(shouldEndInnings({ wickets: 2, legalBalls: 60, runs: 145 }, 20, 145), {
    ended: true,
    reason: 'target_chased',
  });
  assert.deepEqual(shouldEndInnings({ wickets: 2, legalBalls: 60, runs: 100 }, 20, 145), {
    ended: false,
    reason: null,
  });
});
