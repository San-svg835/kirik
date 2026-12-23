import { generateText, isAiConfigured } from './ai/index.js';

const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_AI_COMMENTARY_PER_MIN = 20;
const recentAiTimestamps = [];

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
  };
}

export function buildTemplateCommentary(ballInput) {
  const b = extractBallDataForCommentary(ballInput);
  const ballLabel = `${b.over}.${b.ballInOver}`;

  if (b.isWicket && b.wicket) {
    const kind = b.wicket.kind;
    if (kind === 'caught' && b.wicket.fielder) {
      return `${ballLabel} WICKET! ${b.bowler} gets ${b.batter}, caught by ${b.wicket.fielder} for no run.`;
    }
    if (kind === 'runout' && b.wicket.fielder) {
      return `${ballLabel} WICKET! ${b.batter} is run out by ${b.wicket.fielder} off ${b.bowler}'s delivery!`;
    }
    if (kind === 'stumped' && b.wicket.fielder) {
      return `${ballLabel} WICKET! ${b.batter} is stumped by ${b.wicket.fielder} off ${b.bowler}!`;
    }
    return `${ballLabel} WICKET! ${b.bowler} dismisses ${b.batter} (${kind})!`;
  }

  if (b.extras.type === 'wide') {
    return `${ballLabel} Wide bowled by ${b.bowler} to ${b.batter}, ${b.runs} extra run${b.runs === 1 ? '' : 's'} added.`;
  }
  if (b.extras.type === 'noball') {
    if (b.runsOffBat > 0) {
      return `${ballLabel} No-ball from ${b.bowler}! ${b.batter} takes ${b.runsOffBat} off the bat (${b.runs} total runs).`;
    }
    return `${ballLabel} No-ball called against ${b.bowler} to ${b.batter}, ${b.runs} extra run added.`;
  }
  if (b.extras.type === 'bye' || b.extras.type === 'legbye') {
    const label = b.extras.type === 'bye' ? 'Bye' : 'Leg bye';
    return `${ballLabel} ${label} off ${b.bowler} to ${b.batter}, ${b.runs} run${b.runs === 1 ? '' : 's'} taken.`;
  }

  if (b.runsOffBat === 6) {
    return `${ballLabel} SIX! ${b.batter} launches ${b.bowler} cleanly over the ropes!`;
  }
  if (b.runsOffBat === 4) {
    return `${ballLabel} FOUR! Crisp boundary by ${b.batter} off ${b.bowler}.`;
  }
  if (b.runsOffBat === 0) {
    return `${ballLabel} Dot ball, ${b.bowler} keeps ${b.batter} quiet.`;
  }
  return `${ballLabel} ${b.batter} works ${b.bowler} away for ${b.runsOffBat} run${b.runsOffBat === 1 ? '' : 's'}.`;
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
  const aiFn = options.aiFn || generateText;
  const aiAvailable = options.aiFn ? true : isAiConfigured();

  if (aiAvailable && canUseAiCommentary()) {
    recordAiCommentaryCall();
    try {
      const raw = await aiFn({
        systemPrompt:
          'You are a live cricket commentator. Write EXACTLY ONE short exciting sentence describing ONLY the single delivery JSON provided. Do not mention match totals, prior balls, or any detail not in the JSON.',
        prompt: `Delivery JSON:\n${JSON.stringify(ballOnly)}`,
        timeoutMs: options.timeoutMs || 2000,
      });
      const line = sanitizeOneLine(raw);
      if (line && line.length <= 240) {
        return {
          commentary: line,
          source: 'ai',
        };
      }
    } catch {
      // Fall back cleanly to template if AI fails, times out, or is rate limited
    }
  }

  return {
    commentary: buildTemplateCommentary(ballOnly),
    source: 'template',
  };
}
