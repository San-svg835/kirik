import { generateText, isAiConfigured } from './ai/index.js';

const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_AI_COMMENTARY_PER_MIN = 20;
const AI_COMMENTARY_COOLDOWN_MS = 15_000;
const recentAiTimestamps = [];
let lastProductionAiCallAt = Number.NEGATIVE_INFINITY;

function canUseAiCommentary() {
  const now = Date.now();
  while (recentAiTimestamps.length > 0 && now - recentAiTimestamps[0] > RATE_LIMIT_WINDOW_MS) {
    recentAiTimestamps.shift();
  }
  return recentAiTimestamps.length < MAX_AI_COMMENTARY_PER_MIN;
}

function recordAiCommentaryCall() {
  recentAiTimestamps.push(Date.now());
}

export function resetCommentaryRateLimit() {
  recentAiTimestamps.length = 0;
  lastProductionAiCallAt = Number.NEGATIVE_INFINITY;
}

export function extractBallDataForCommentary(ball) {
  return {
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    isLegal: Boolean(ball.isLegal),
    batter: ball.batter,
    bowler: ball.bowler,
    runs: Number(ball.runs || 0),
    runsOffBat: Number(ball.runsOffBat || 0),
    extras: {
      type: ball.extras?.type || 'none',
      runs: Number(ball.extras?.runs || 0),
    },
    isWicket: Boolean(ball.isWicket),
    wicket: ball.wicket
      ? {
          kind: ball.wicket.kind,
          batterOut: ball.wicket.batterOut,
          fielder: ball.wicket.fielder || null,
        }
      : null,
    scoreboard: ball.scoreboard
      ? {
          runs: Number(ball.scoreboard.runs || 0),
          wickets: Number(ball.scoreboard.wickets || 0),
          legalBalls: Number(ball.scoreboard.legalBalls || 0),
          overs: ball.scoreboard.overs || '0.0',
          runRate: Number(ball.scoreboard.runRate || 0),
        }
      : null,
    target:
      ball.target !== null && ball.target !== undefined && Number.isFinite(Number(ball.target))
        ? Number(ball.target)
        : null,
    oversLimit:
      ball.oversLimit !== null &&
      ball.oversLimit !== undefined &&
      Number.isFinite(Number(ball.oversLimit))
        ? Number(ball.oversLimit)
        : null,
    phase: ball.phase || '',
    statusText: ball.statusText || '',
    currentPlayers: ball.currentPlayers || null,
  };
}

function matchSituation(b) {
  if (!b.scoreboard) return '';
  if (b.phase === 'completed' && b.statusText) return ` ${b.statusText}.`;

  if (b.innings === 2 && b.target && b.oversLimit) {
    const ballsRemaining = Math.max(
      0,
      b.oversLimit * 6 - b.scoreboard.legalBalls
    );
    const runsNeeded = Math.max(0, b.target - b.scoreboard.runs);
    if (runsNeeded > 0 && ballsRemaining <= 12) {
      return ` ${runsNeeded} needed from ${ballsRemaining} balls.`;
    }
  }

  return ` Score ${b.scoreboard.runs}/${b.scoreboard.wickets} after ${b.scoreboard.overs} overs.`;
}

export function buildTemplateCommentary(ballInput) {
  const b = extractBallDataForCommentary(ballInput);
  const ballLabel = `${b.over}.${b.ballInOver}`;
  const situation = matchSituation(b);

  if (b.isWicket && b.wicket) {
    const kind = b.wicket.kind;
    if (kind === 'caught' && b.wicket.fielder) {
      return `${ballLabel} WICKET! ${b.bowler} has ${b.batter} caught by ${b.wicket.fielder}.${situation}`;
    }
    if (kind === 'runout' && b.wicket.fielder) {
      return `${ballLabel} WICKET! ${b.batter} is run out by ${b.wicket.fielder} off ${b.bowler}'s delivery.${situation}`;
    }
    if (kind === 'stumped' && b.wicket.fielder) {
      return `${ballLabel} WICKET! ${b.batter} is stumped by ${b.wicket.fielder} off ${b.bowler}.${situation}`;
    }
    return `${ballLabel} WICKET! ${b.bowler} dismisses ${b.batter} (${kind}).${situation}`;
  }

  if (b.isWicket) {
    return `${ballLabel} WICKET! A dismissal is recorded for ${b.batter}.${situation}`;
  }

  if (b.extras.type === 'wide') {
    return `${ballLabel} Wide from ${b.bowler}; ${b.runs} extra run${b.runs === 1 ? '' : 's'} added.${situation}`;
  }
  if (b.extras.type === 'noball') {
    if (b.runsOffBat > 0) {
      return `${ballLabel} No-ball from ${b.bowler}; ${b.batter} adds ${b.runsOffBat} off the bat, ${b.runs} in total.${situation}`;
    }
    return `${ballLabel} No-ball against ${b.bowler}; ${b.runs} extra run added.${situation}`;
  }
  if (b.extras.type === 'bye' || b.extras.type === 'legbye') {
    const label = b.extras.type === 'bye' ? 'Bye' : 'Leg bye';
    return `${ballLabel} ${label}: ${b.runs} run${b.runs === 1 ? '' : 's'} added to the total.${situation}`;
  }

  if (b.runsOffBat === 6) {
    return `${ballLabel} SIX! ${b.batter} sends ${b.bowler}'s delivery over the rope.${situation}`;
  }
  if (b.runsOffBat === 4) {
    return `${ballLabel} FOUR! ${b.batter} finds the boundary off ${b.bowler}.${situation}`;
  }
  if (b.runsOffBat === 0) {
    return `${ballLabel} A dot ball; ${b.bowler} keeps ${b.batter} scoreless this delivery.${situation}`;
  }
  return `${ballLabel} ${b.batter} takes ${b.runsOffBat} off ${b.bowler}.${situation}`;
}

function isEventFaithful(line, ball) {
  const validNumbers = new Set(
    JSON.stringify(ball).match(/\d+(?:\.\d+)?/g) || []
  );
  validNumbers.add(`${ball.over}.${ball.ballInOver}`);
  const mentionedNumbers = line.match(/\d+(?:\.\d+)?/g) || [];
  if (mentionedNumbers.some((number) => !validNumbers.has(number))) return false;

  if (!ball.isWicket && /\b(wicket|dismiss(?:ed|al)?|caught|stumped|run[- ]out|bowled (?!by))\b/i.test(line)) {
    return false;
  }
  if (ball.runsOffBat !== 4 && /\b(four|boundary|boundaries)\b/i.test(line)) return false;
  if (ball.runsOffBat !== 6 && /\b(six|maximum)\b/i.test(line)) return false;
  if (ball.extras.type !== 'wide' && /\bwide\b/i.test(line)) return false;
  if (ball.extras.type !== 'noball' && /\bno[- ]ball\b/i.test(line)) return false;
  return true;
}

export function sanitizeOneLine(text) {
  return String(text || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^["']|["']$/g, '')
    .trim();
}

export async function generateBallCommentary(ballInput, options = {}) {
  const ballOnly = extractBallDataForCommentary(ballInput);
  const hasInjectedAiFn = typeof options.aiFn === 'function';
  const aiFn = hasInjectedAiFn ? options.aiFn : generateText;
  const aiAvailable = hasInjectedAiFn || isAiConfigured();
  const now = Date.now();
  const productionCooldownElapsed =
    hasInjectedAiFn || now - lastProductionAiCallAt >= AI_COMMENTARY_COOLDOWN_MS;

  if (aiAvailable && productionCooldownElapsed && canUseAiCommentary()) {
    if (!hasInjectedAiFn) lastProductionAiCallAt = now;
    recordAiCommentaryCall();

    try {
      const raw = await aiFn({
        systemPrompt:
          'You are an engaging live cricket commentator. Write one concise, energetic sentence about this delivery and its verified match situation. Use only the names, scores, target, and events in the JSON. Never add a wicket, boundary, run, partnership, player performance, or result that is not explicitly supported. Keep the excitement measured and avoid repeated stock phrases.',
        prompt: `Delivery JSON:\n${JSON.stringify(ballOnly)}`,
        timeoutMs: options.timeoutMs || 2000,
      });

      const line = sanitizeOneLine(raw);

      if (line && line.length <= 240 && isEventFaithful(line, ballOnly)) {
        console.info('[Commentary] AI commentary generated and verified.');

        return {
          commentary: line,
          source: 'ai',
        };
      }

      console.warn('[Commentary] AI commentary rejected by validation.');
    } catch (err) {
      console.error('[Commentary] AI provider failed:', err?.message || err);
      options.onAiError?.(err);
    }
  }

  return {
    commentary: buildTemplateCommentary(ballOnly),
    source: 'template',
  };
}
