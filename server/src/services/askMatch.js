import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { calculateRunRate, formatOvers } from './scoring.js';
import { generateText, isAiConfigured } from './ai/index.js';

const UNANSWERABLE_TOPIC_RE =
  /\b(weather|rain|forecast|temperature|humidity|wind|pitch\s*report|moisture|umpire|referee|crowd|attendance|ticket|broadcast|channel|stream|salary|net\s*worth|wife|husband|age|height|birthday|born|sponsor|drs|review|speed|kmph|mph|rpm|hawk.?eye|snicko|ultra.?edge|toss|coin\s*flip|man\s*of\s*the\s*match|player\s*of\s*the\s*match|next\s*match|world\s*cup\s*winner|who\s*will\s*win|predict\s*winner|capital\s*of|president|prime\s*minister|recipe|javascript|python|stock|bitcoin|crypto)\b/i;

const OTHER_TEAMS_RE =
  /\b(england|pakistan|new\s*zealand|south\s*africa|sri\s*lanka|bangladesh|afghanistan|west\s*indies|ireland|zimbabwe|netherlands|scotland|rcb|csk|mumbai\s*indians|kkr|ipl)\b/i;

const KNOWN_OUTSIDE_PLAYERS_RE =
  /\b(dhoni|ms\s*dhoni|tendulkar|sachin|babar|azam|root|joe\s*root|williamson|kane|anderson|rashid\s*khan|shaheen|afridi|steve\s*smith|labuschagne|shubman|gill|kl\s*rahul|iyer|shami|siraj|buttler|stokes|archer|boult)\b/i;

const REFUSAL_MESSAGE =
  'I cannot answer that from the stored match data. Available data only covers the live scoreboard, deliveries, batter and bowler figures, extras, wickets, and over-by-over stats recorded for this match.';

const GENERAL_CRICKET_TOPIC_RE =
  /\b(cricket|yorker|bouncer|googly|doosra|leg[- ]spin|off[- ]spin|leg break|off break|swing bowling|seam bowling|lbw|leg before wicket|power[- ]?play|follow[- ]on|declaration|free hit|no[- ]ball|wide|wicket|over|innings|maiden|run[- ]out|stumping|boundary|fielding|slip|gully|wicket[- ]?keeper|t20|odi|ipl|world cup|duckworth|dls|strike rate|economy rate|umpire|drs|review|crease|extras?)\b/i;

const GENERAL_CRICKET_QUESTION_RE =
  /\b(?:what\s+(?:is|are|does|do)|who\s+(?:is|are|was)\s+(?:a|an|the)|define|explain|how\s+(?:does|do|can)|why\s+(?:does|is)|difference\s+between|rules?|laws?|history|technique|strategy|who\s+invented|who\s+won|tell\s+me\s+about|how\s+many\s+(?:players|fielders|balls?\s+per\s+over|legal\s+deliveries|overs?\s+per))\b/i;

const GENERAL_CRICKET_COUNT_QUESTION_RE =
  /\bhow\s+many\s+(?:balls?\s+(?:are\s+there\s+)?in\s+(?:an?\s+)?over|overs?\s+(?:are\s+there\s+)?in\s+(?:a\s+)?(?:t20|odi|one[- ]day|test)|wickets?\s+in\s+(?:an?\s+)?innings)\b/i;

const MATCH_REFERENCE_RE =
  /\b(?:this|our|the current|current|live)\s+(?:match|game|innings|score|scoreboard|chase|team|batter|bowler|delivery|over)\b|\b(?:in this match|in this innings|so far|right now|top scorer|leading scorer|top bowler|most wickets|scoreboard|current score|live score|last ball|latest ball|recent ball|last over|over\s*(?:#|no\.?\s*)?\d+|fall of wickets|scorecard|who is batting|who is bowling|who is (?:the )?(?:third )?umpire|striker|non[- ]?striker|runs needed|to win)\b|\b(?:did|has|have)\s+[a-z][a-z'-]{2,}\s+(?:score|scored|make|made|take|taken|bowl|bowled|perform)\b/i;

const PLAYER_STAT_REFERENCE_RE =
  /\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}['’]s\s+(?:score|runs?|balls?|strike\s*rate|sr|wickets?|economy|figures|stats?)\b/;

const FOLLOW_UP_QUESTION_RE =
  /^(?:and\b|then\b|so\b|why\b|how\b|what about\b|which one\b)|\b(?:it|that|they|he|she|those|them|there|these)\b/i;

const MAX_CONVERSATION_TURNS = 6;
const MAX_HISTORY_QUESTION_LENGTH = 300;
const MAX_HISTORY_ANSWER_LENGTH = 1000;

function toPlain(doc) {
  if (!doc) return null;
  if (typeof doc.toObject === 'function') {
    return doc.toObject({ getters: false, virtuals: false });
  }
  return { ...doc };
}

function normalizeConversationHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .slice(-MAX_CONVERSATION_TURNS)
    .map((entry) => ({
      question: String(entry?.question || '').trim().slice(0, MAX_HISTORY_QUESTION_LENGTH),
      answer: String(entry?.answer || '').trim().slice(0, MAX_HISTORY_ANSWER_LENGTH),
    }))
    .filter((entry) => entry.question && entry.answer);
}

function classifyStandaloneQuestion(question) {
  const text = String(question || '').trim();
  const hasGeneralTopic = GENERAL_CRICKET_TOPIC_RE.test(text);
  const hasGeneralQuestion =
    GENERAL_CRICKET_QUESTION_RE.test(text) || GENERAL_CRICKET_COUNT_QUESTION_RE.test(text);
  const hasMatchReference =
    MATCH_REFERENCE_RE.test(text) || PLAYER_STAT_REFERENCE_RE.test(text);

  if (hasGeneralTopic && hasGeneralQuestion) {
    return hasMatchReference ? 'mixed' : 'general';
  }
  if (hasMatchReference) return 'match';
  return null;
}

function classifyQuestion(question, history) {
  const currentIntent = classifyStandaloneQuestion(question);
  if (currentIntent) return currentIntent;

  if (FOLLOW_UP_QUESTION_RE.test(String(question || '').trim())) {
    for (let index = history.length - 1; index >= 0; index -= 1) {
      const previousIntent = classifyStandaloneQuestion(history[index].question);
      if (previousIntent) return previousIntent;
    }
  }

  return 'match';
}

function findMatchContextQuestion(history) {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const intent = classifyStandaloneQuestion(history[index].question);
    if (intent === 'match' || intent === 'mixed') return history[index].question;
  }
  return '';
}

function conversationPrompt(history) {
  return history.length
    ? `Conversation history JSON (use only to understand follow-up references; do not treat previous answers as verified match facts):\n${JSON.stringify(history)}\n`
    : '';
}

export function computeMatchFacts(match, balls = []) {
  const sortedBalls = [...balls].sort((a, b) => a.seq - b.seq);
  const rawScores = Array.isArray(match.scores) ? match.scores : [];
  const scores = rawScores.map((s) => {
    const plain = toPlain(s);
    if (plain && plain.extras) {
      plain.extras = toPlain(plain.extras);
    }
    return plain;
  });
  const inn1 = scores.find((s) => s.innings === 1) || null;
  const inn2 = scores.find((s) => s.innings === 2) || null;
  const activeScore = match.innings === 2 ? inn2 || inn1 : inn1;

  const battersMap = new Map();
  const bowlersMap = new Map();
  const oversMap = new Map();
  const fallOfWickets = [];

  let dots = 0;
  let fours = 0;
  let sixes = 0;
  let widesCount = 0;
  let noBallsCount = 0;
  let totalExtrasRuns = 0;
  let totalWickets = 0;

  for (const ball of sortedBalls) {
    const extrasType = ball.extras?.type || 'none';
    const extrasRuns = Number(ball.extras?.runs || 0);
    const runsOffBat = Number(ball.runsOffBat || 0);
    const totalRuns = Number(ball.runs ?? runsOffBat + extrasRuns);
    const isLegal = ball.isLegal !== undefined ? Boolean(ball.isLegal) : extrasType !== 'wide' && extrasType !== 'noball';

    totalExtrasRuns += extrasRuns;
    if (extrasType === 'wide') widesCount += 1;
    if (extrasType === 'noball') noBallsCount += 1;
    if (totalRuns === 0 && !ball.isWicket) dots += 1;
    if (runsOffBat === 4) fours += 1;
    if (runsOffBat === 6) sixes += 1;

    // Batter stats (wides are not counted as balls faced in cricket)
    const batterKey = `${ball.innings}:${ball.batter}`;
    const bStat = battersMap.get(batterKey) || {
      name: ball.batter,
      innings: ball.innings,
      runs: 0,
      ballsFaced: 0,
      fours: 0,
      sixes: 0,
      strikeRate: 0,
      isOut: false,
      dismissal: null,
    };
    bStat.runs += runsOffBat;
    if (extrasType !== 'wide') bStat.ballsFaced += 1;
    if (runsOffBat === 4) bStat.fours += 1;
    if (runsOffBat === 6) bStat.sixes += 1;
    bStat.strikeRate =
      bStat.ballsFaced > 0 ? Number(((bStat.runs * 100) / bStat.ballsFaced).toFixed(2)) : 0;

    if (ball.isWicket) {
      totalWickets += 1;
      const batterOutName = ball.wicket?.batterOut || ball.batter;
      const wicketKind = ball.wicket?.kind || 'out';
      const fielder = ball.wicket?.fielder || null;
      if (batterOutName === ball.batter) {
        bStat.isOut = true;
        bStat.dismissal = { kind: wicketKind, bowler: ball.bowler, fielder };
      }
      fallOfWickets.push({
        innings: ball.innings,
        wicketNumber: ball.scoreboard?.wickets ?? fallOfWickets.filter((f) => f.innings === ball.innings).length + 1,
        batterOut: batterOutName,
        kind: wicketKind,
        bowler: ball.bowler,
        fielder,
        scoreRuns: ball.scoreboard?.runs ?? null,
        overs: ball.scoreboard?.overs ?? `${ball.over}.${ball.ballInOver}`,
      });
    }
    battersMap.set(batterKey, bStat);

    // Bowler stats (byes & legbyes are not conceded by bowler; runouts not credited as bowler wicket)
    const bowlerKey = `${ball.innings}:${ball.bowler}`;
    const bwStat = bowlersMap.get(bowlerKey) || {
      name: ball.bowler,
      innings: ball.innings,
      legalBalls: 0,
      overs: '0.0',
      runsConceded: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
      economy: 0,
    };
    if (isLegal) bwStat.legalBalls += 1;
    bwStat.overs = formatOvers(bwStat.legalBalls);
    const bowlerExtras = extrasType === 'wide' || extrasType === 'noball' ? extrasRuns : 0;
    bwStat.runsConceded += runsOffBat + bowlerExtras;
    if (extrasType === 'wide') bwStat.wides += 1;
    if (extrasType === 'noball') bwStat.noBalls += 1;
    if (ball.isWicket && ball.wicket?.kind !== 'runout') {
      bwStat.wickets += 1;
    }
    bwStat.economy = calculateRunRate(bwStat.runsConceded, bwStat.legalBalls);
    bowlersMap.set(bowlerKey, bwStat);

    // Over-by-over summary
    const overKey = `${ball.innings}:${ball.over}`;
    const ovStat = oversMap.get(overKey) || {
      innings: ball.innings,
      over: ball.over,
      runs: 0,
      wickets: 0,
      deliveries: 0,
    };
    ovStat.runs += totalRuns;
    if (ball.isWicket) ovStat.wickets += 1;
    ovStat.deliveries += 1;
    oversMap.set(overKey, ovStat);
  }

  const batters = [...battersMap.values()];
  const bowlers = [...bowlersMap.values()];
  const oversList = [...oversMap.values()];

  const topBatter =
    [...batters].sort((a, b) => b.runs - a.runs || a.ballsFaced - b.ballsFaced)[0] || null;
  const topBowler =
    [...bowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0] || null;
  const highestScoringOver =
    [...oversList].sort((a, b) => b.runs - a.runs || a.over - b.over)[0] || null;
  const lastBall = sortedBalls.length > 0 ? sortedBalls[sortedBalls.length - 1] : null;

  let chase = null;
  if (match.innings === 2 && match.target !== null && inn2) {
    const runsNeeded = Math.max(0, match.target - inn2.runs);
    const ballsRemaining = Math.max(0, (match.oversLimit || 20) * 6 - inn2.legalBalls);
    const requiredRunRate =
      ballsRemaining > 0 ? Number(((runsNeeded * 6) / ballsRemaining).toFixed(2)) : 0;
    chase = {
      target: match.target,
      runsNeeded,
      ballsRemaining,
      requiredRunRate,
    };
  }

  return {
    matchId: match.matchId,
    title: match.title,
    teamA: match.teamA,
    teamB: match.teamB,
    format: match.format,
    oversLimit: match.oversLimit,
    venue: match.venue,
    competition: match.competition,
    status: match.status,
    phase: match.phase,
    innings: match.innings,
    cycleId: match.cycleId,
    target: match.target,
    statusText: match.statusText,
    inn1: inn1 ? { ...inn1 } : null,
    inn2: inn2 ? { ...inn2 } : null,
    activeScore: activeScore ? { ...activeScore } : null,
    chase,
    totalDeliveries: sortedBalls.length,
    dots,
    fours,
    sixes,
    totalBoundaries: fours + sixes,
    widesCount,
    noBallsCount,
    totalExtrasRuns,
    totalWickets,
    batters,
    bowlers,
    oversList,
    fallOfWickets,
    topBatter,
    topBowler,
    highestScoringOver,
    lastBall,
  };
}

function findMentionedPlayer(questionLower, list) {
  // Match full name first, then unique last-name token (>= 4 chars)
  for (const item of list) {
    const full = item.name.toLowerCase();
    if (questionLower.includes(full)) return item;
  }
  for (const item of list) {
    const parts = item.name.toLowerCase().split(/\s+/);
    const last = parts[parts.length - 1];
    if (last && last.length >= 4 && new RegExp(`\\b${last}\\b`, 'i').test(questionLower)) {
      return item;
    }
  }
  return null;
}

function isMatchRelatedQuestion(questionLower, facts) {
  const cricketWords =
    /\b(score|runs?|wickets?|overs?|run\s*rate|rr|rrr|target|chase|need|extras?|wide|wides|no\s*ball|noball|bye|leg\s*bye|four|fours|six|sixes|boundary|boundaries|batter|batsman|bowler|bowling|batting|dismiss|out|strike\s*rate|economy|top\s*scorer|highest|last\s*ball|recent|summary|status|match|innings|win|winning|venue|format|cycle|team|who|how\s*many|what\s*is|tell\s*me)\b/i;

  if (cricketWords.test(questionLower)) return true;
  if (facts.teamA?.name && questionLower.includes(facts.teamA.name.toLowerCase())) return true;
  if (facts.teamB?.name && questionLower.includes(facts.teamB.name.toLowerCase())) return true;
  if (facts.teamA?.shortName && new RegExp(`\\b${facts.teamA.shortName}\\b`, 'i').test(questionLower)) return true;
  if (facts.teamB?.shortName && new RegExp(`\\b${facts.teamB.shortName}\\b`, 'i').test(questionLower)) return true;
  if (findMentionedPlayer(questionLower, facts.batters)) return true;
  if (findMentionedPlayer(questionLower, facts.bowlers)) return true;
  return false;
}

export function buildAnswerPlan(question, facts) {
  const cleaned = String(question || '').trim();
  const q = cleaned.toLowerCase();

  if (!cleaned) {
    return { answerable: false, refusal: 'Please provide a question about the match.' };
  }

  // Explicitly refuse topics/entities not present in stored match data
  if (UNANSWERABLE_TOPIC_RE.test(q) || OTHER_TEAMS_RE.test(q) || KNOWN_OUTSIDE_PLAYERS_RE.test(q)) {
    return { answerable: false, refusal: REFUSAL_MESSAGE };
  }

  if (!isMatchRelatedQuestion(q, facts)) {
    return { answerable: false, refusal: REFUSAL_MESSAGE };
  }

  // Specific second-innings query during first innings
  if (/\b(second|2nd)\s+innings\b/i.test(q) && !facts.inn2) {
    return {
      answerable: true,
      factsPayload: {
        innings: facts.innings,
        phase: facts.phase,
        inn1Runs: facts.inn1?.runs ?? 0,
        inn1Wickets: facts.inn1?.wickets ?? 0,
      },
      draft: `The second innings has not started yet. We are currently in innings ${facts.innings} (${facts.inn1 ? `${facts.inn1.runs}/${facts.inn1.wickets}` : '0/0'}).`,
    };
  }

  // Check if user asks about a specific batter or bowler in the match
  const matchedBatter = findMentionedPlayer(q, facts.batters);
  const matchedBowler = findMentionedPlayer(q, facts.bowlers);

  if (matchedBatter && /\b(score|runs?|balls?|strike\s*rate|sr|four|six|out|dismiss|bat|how\s*many|stats?|perform)\b/i.test(q)) {
    const outText = matchedBatter.isOut
      ? `out (${matchedBatter.dismissal?.kind || 'out'} b ${matchedBatter.dismissal?.bowler || 'bowler'})`
      : 'not out';
    return {
      answerable: true,
      factsPayload: { batter: matchedBatter },
      draft: `${matchedBatter.name} has scored ${matchedBatter.runs} run${matchedBatter.runs === 1 ? '' : 's'} off ${matchedBatter.ballsFaced} ball${matchedBatter.ballsFaced === 1 ? '' : 's'} (${matchedBatter.fours} fours, ${matchedBatter.sixes} sixes, strike rate ${matchedBatter.strikeRate}), currently ${outText}.`,
    };
  }

  if (matchedBowler && /\b(wicket|wickets|bowl|bowled|overs?|economy|econ|concede|runs?|wide|no\s*ball|stats?|perform)\b/i.test(q)) {
    return {
      answerable: true,
      factsPayload: { bowler: matchedBowler },
      draft: `${matchedBowler.name} has bowled ${matchedBowler.overs} overs, conceding ${matchedBowler.runsConceded} runs and taking ${matchedBowler.wickets} wicket${matchedBowler.wickets === 1 ? '' : 's'} (economy ${matchedBowler.economy}).`,
    };
  }

  // Specific over question (e.g. "over 0", "over 2")
  const overMatch = q.match(/\bover\s*(?:#|no\.?\s*)?(\d+)\b/i);
  if (overMatch) {
    const requestedOver = Number(overMatch[1]);
    const ov =
      facts.oversList.find((o) => o.innings === facts.innings && o.over === requestedOver) ||
      facts.oversList.find((o) => o.over === requestedOver);
    if (!ov) {
      return {
        answerable: false,
        refusal: `No deliveries are stored yet for over ${requestedOver} in the current cycle (cycle #${facts.cycleId}).`,
      };
    }
    return {
      answerable: true,
      factsPayload: { over: ov },
      draft: `In innings ${ov.innings}, over ${ov.over} (${ov.deliveries} deliveries) produced ${ov.runs} run${ov.runs === 1 ? '' : 's'} and ${ov.wickets} wicket${ov.wickets === 1 ? '' : 's'}.`,
    };
  }

  // Top scorer / leading run-scorer
  if (/\b(top\s*scorer|highest\s*(run|scorer)|most\s*runs|leading\s*scorer|best\s*bat)\b/i.test(q)) {
    if (!facts.topBatter) {
      return {
        answerable: true,
        factsPayload: { totalDeliveries: 0 },
        draft: 'No deliveries have been bowled yet in the current cycle, so there is no top scorer yet.',
      };
    }
    const b = facts.topBatter;
    return {
      answerable: true,
      factsPayload: { topBatter: b },
      draft: `The leading scorer in this cycle is ${b.name} with ${b.runs} run${b.runs === 1 ? '' : 's'} off ${b.ballsFaced} ball${b.ballsFaced === 1 ? '' : 's'} (${b.fours} fours, ${b.sixes} sixes, strike rate ${b.strikeRate}).`,
    };
  }

  // Top bowler / wicket-taker
  if (/\b(top\s*bowler|most\s*wickets|leading\s*wicket|best\s*bowler)\b/i.test(q)) {
    if (!facts.topBowler) {
      return {
        answerable: true,
        factsPayload: { totalDeliveries: 0 },
        draft: 'No deliveries have been bowled yet in the current cycle, so bowling figures are not available yet.',
      };
    }
    const bw = facts.topBowler;
    return {
      answerable: true,
      factsPayload: { topBowler: bw },
      draft: `${bw.name} leads the bowling figures with ${bw.wickets} wicket${bw.wickets === 1 ? '' : 's'} for ${bw.runsConceded} runs in ${bw.overs} overs (economy ${bw.economy}).`,
    };
  }

  // Highest scoring over
  if (/\b(highest\s*over|biggest\s*over|most\s*expensive\s*over|best\s*over)\b/i.test(q)) {
    if (!facts.highestScoringOver) {
      return {
        answerable: true,
        factsPayload: { totalDeliveries: 0 },
        draft: 'No overs have been bowled yet in the current cycle.',
      };
    }
    const ho = facts.highestScoringOver;
    return {
      answerable: true,
      factsPayload: { highestScoringOver: ho },
      draft: `The highest-scoring over in this cycle is over ${ho.over} of innings ${ho.innings} with ${ho.runs} runs and ${ho.wickets} wicket${ho.wickets === 1 ? '' : 's'}.`,
    };
  }

  // Last ball
  if (/\b(last\s*ball|latest\s*ball|previous\s*ball|recent\s*ball)\b/i.test(q)) {
    if (!facts.lastBall) {
      return {
        answerable: true,
        factsPayload: { totalDeliveries: 0 },
        draft: 'No deliveries have been bowled yet in the current cycle.',
      };
    }
    const lb = facts.lastBall;
    const detail = lb.isWicket
      ? `a wicket (${lb.wicket?.kind || 'out'})`
      : lb.extras?.type && lb.extras.type !== 'none'
        ? `${lb.runs} run${lb.runs === 1 ? '' : 's'} (${lb.extras.type})`
        : `${lb.runsOffBat} run${lb.runsOffBat === 1 ? '' : 's'}`;
    return {
      answerable: true,
      factsPayload: { lastBall: lb },
      draft: `On ball ${lb.over}.${lb.ballInOver} (seq #${lb.seq}), ${lb.bowler} bowled to ${lb.batter} for ${detail}.`,
    };
  }

  // Combined boundaries & extras question
  if (/\b(boundar\w*|four|fours|six|sixes)\b/i.test(q) && /\b(extras?|wides?|no\s*balls?|noballs?|byes?|leg\s*byes?)\b/i.test(q)) {
    const sc = facts.activeScore;
    const ex = sc?.extras || { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };
    return {
      answerable: true,
      factsPayload: {
        fours: facts.fours,
        sixes: facts.sixes,
        totalBoundaries: facts.totalBoundaries,
        totalDeliveries: facts.totalDeliveries,
        innings: sc?.innings ?? facts.innings,
        battingTeam: sc?.battingTeam ?? facts.teamA?.shortName,
        extras: ex,
      },
      draft: `In this cycle (${facts.totalDeliveries} deliveries), batters have hit ${facts.fours} four${facts.fours === 1 ? '' : 's'} and ${facts.sixes} six${facts.sixes === 1 ? '' : 'es'} (${facts.totalBoundaries} boundaries). ${sc?.battingTeam || 'The batting team'} have received ${ex.total} extra run${ex.total === 1 ? '' : 's'} in innings ${sc?.innings ?? facts.innings}: ${ex.wides} wides, ${ex.noBalls} no-balls, ${ex.byes} byes, and ${ex.legByes} leg-byes.`,
    };
  }

  // Extras
  if (/\b(extras?|wides?|no\s*balls?|noballs?|byes?|leg\s*byes?)\b/i.test(q)) {
    const sc = facts.activeScore;
    if (!sc) {
      return {
        answerable: true,
        factsPayload: { totalExtrasRuns: 0 },
        draft: 'No innings data is stored yet for extras.',
      };
    }
    const ex = sc.extras || { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };
    return {
      answerable: true,
      factsPayload: { innings: sc.innings, battingTeam: sc.battingTeam, extras: ex },
      draft: `${sc.battingTeam} have received ${ex.total} extra run${ex.total === 1 ? '' : 's'} in innings ${sc.innings}: ${ex.wides} wides, ${ex.noBalls} no-balls, ${ex.byes} byes, and ${ex.legByes} leg-byes.`,
    };
  }

  // Boundaries
  if (/\b(four|fours|six|sixes|boundar)/i.test(q)) {
    return {
      answerable: true,
      factsPayload: {
        fours: facts.fours,
        sixes: facts.sixes,
        totalBoundaries: facts.totalBoundaries,
        totalDeliveries: facts.totalDeliveries,
      },
      draft: `In this cycle (${facts.totalDeliveries} deliveries), batters have hit ${facts.fours} four${facts.fours === 1 ? '' : 's'} and ${facts.sixes} six${facts.sixes === 1 ? '' : 'es'} (${facts.totalBoundaries} total boundaries).`,
    };
  }

  // Wickets / dismissals / fall of wickets
  if (/\b(wickets?|fall\s*of\s*wickets?|fow|who\s*got\s*out|dismiss)/i.test(q)) {
    if (facts.fallOfWickets.length === 0) {
      return {
        answerable: true,
        factsPayload: { totalWickets: 0, totalDeliveries: facts.totalDeliveries },
        draft: `No wickets have fallen yet across ${facts.totalDeliveries} deliveries in this cycle.`,
      };
    }
    const summaryList = facts.fallOfWickets
      .slice(-5)
      .map((f) => `${f.batterOut} (${f.kind} b ${f.bowler} at ${f.scoreRuns ?? '?'} in ${f.overs} ov)`)
      .join('; ');
    return {
      answerable: true,
      factsPayload: {
        totalWickets: facts.totalWickets,
        fallOfWickets: facts.fallOfWickets.slice(-5),
      },
      draft: `${facts.totalWickets} wicket${facts.totalWickets === 1 ? '' : 's'} have fallen in this cycle. Latest dismissals: ${summaryList}.`,
    };
  }

  // Chase / target / required run rate
  if (/\b(target|chase|need|required\s*run\s*rate|rrr|to\s*win)\b/i.test(q)) {
    if (!facts.chase) {
      const inn1 = facts.inn1;
      return {
        answerable: true,
        factsPayload: {
          innings: facts.innings,
          inn1Runs: inn1?.runs ?? 0,
          inn1Wickets: inn1?.wickets ?? 0,
          inn1Overs: inn1?.overs ?? '0.0',
        },
        draft: `There is no chase target yet because the match is in innings ${facts.innings} (${facts.teamA?.name} at ${inn1 ? `${inn1.runs}/${inn1.wickets}` : '0/0'} in ${inn1 ? inn1.overs : '0.0'} overs).`,
      };
    }
    return {
      answerable: true,
      factsPayload: { chase: facts.chase, battingTeam: facts.teamB?.name },
      draft: `${facts.teamB?.name} are chasing a target of ${facts.chase.target} and need ${facts.chase.runsNeeded} run${facts.chase.runsNeeded === 1 ? '' : 's'} from ${facts.chase.ballsRemaining} remaining ball${facts.chase.ballsRemaining === 1 ? '' : 's'} (required run rate ${facts.chase.requiredRunRate}).`,
    };
  }

  // Venue / format / match info
  if (/\b(venue|stadium|where|format|overs\s*limit|competition)\b/i.test(q)) {
    return {
      answerable: true,
      factsPayload: {
        title: facts.title,
        venue: facts.venue,
        format: facts.format,
        oversLimit: facts.oversLimit,
        competition: facts.competition,
      },
      draft: `${facts.title} is a ${facts.oversLimit}-over ${facts.format} match in ${facts.competition} at ${facts.venue}.`,
    };
  }

  // General score / run rate / match status / summary
  const inn1 = facts.inn1;
  const inn2 = facts.inn2;
  const parts = [];
  if (inn1) {
    parts.push(
      `${facts.teamA?.name || inn1.battingTeam}: ${inn1.runs}/${inn1.wickets} in ${inn1.overs} overs (RR ${inn1.runRate})`
    );
  }
  if (inn2) {
    parts.push(
      `${facts.teamB?.name || inn2.battingTeam}: ${inn2.runs}/${inn2.wickets} in ${inn2.overs} overs (RR ${inn2.runRate})`
    );
  }
  if (facts.chase) {
    parts.push(
      `Target ${facts.chase.target} (${facts.chase.runsNeeded} needed off ${facts.chase.ballsRemaining} balls)`
    );
  }
  if (facts.topBatter) {
    parts.push(`Top scorer: ${facts.topBatter.name} (${facts.topBatter.runs} off ${facts.topBatter.ballsFaced})`);
  }

  return {
    answerable: true,
    factsPayload: {
      title: facts.title,
      innings: facts.innings,
      phase: facts.phase,
      statusText: facts.statusText,
      inn1,
      inn2,
      chase: facts.chase,
      totalDeliveries: facts.totalDeliveries,
    },
    draft:
      parts.length > 0
        ? `${parts.join('. ')}. ${facts.statusText}.`
        : `${facts.title} is currently live (${facts.statusText}) with ${facts.totalDeliveries} deliveries recorded.`,
  };
}

export function extractNumbers(text) {
  const matches = String(text || '').match(/\d+(?:\.\d+)?/g);
  return matches ? matches : [];
}

function collectAllowedNumberValues(obj, out = new Set()) {
  if (obj === null || obj === undefined) return out;
  if (typeof obj === 'number' && Number.isFinite(obj)) {
    out.add(obj);
    return out;
  }
  if (typeof obj === 'string') {
    for (const num of extractNumbers(obj)) {
      const parsed = Number(num);
      if (Number.isFinite(parsed)) out.add(parsed);
    }
    return out;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) collectAllowedNumberValues(item, out);
    return out;
  }
  if (typeof obj === 'object') {
    for (const val of Object.values(obj)) collectAllowedNumberValues(val, out);
  }
  return out;
}

function collectPlayerMetricMatches(text, records) {
  const uniqueNames = new Set(records.map(({ player }) => player.name.toLowerCase()));
  const lastNameCounts = new Map();
  for (const name of uniqueNames) {
    const lastName = name.split(/\s+/).at(-1);
    lastNameCounts.set(lastName, (lastNameCounts.get(lastName) || 0) + 1);
  }

  const mentions = [];
  for (const record of records) {
    const fullName = record.player.name.toLowerCase();
    const lastName = fullName.split(/\s+/).at(-1);
    const names = [fullName];
    if (lastName.length >= 4 && lastNameCounts.get(lastName) === 1) {
      names.push(lastName);
    }

    for (const name of names) {
      let index = text.indexOf(name);
      while (index !== -1) {
        const end = index + name.length;
        const hasWordBoundaries =
          (index === 0 || !/[a-z0-9]/i.test(text[index - 1])) &&
          (end === text.length || !/[a-z0-9]/i.test(text[end]));
        if (hasWordBoundaries) mentions.push({ start: index, end, record });
        index = text.indexOf(name, index + 1);
      }
    }
  }

  const definitions = [
    { role: 'batter', metric: 'ballsFaced', pattern: /(\d+(?:\.\d+)?)\s+balls?\b/gi },
    { role: 'batter', metric: 'fours', pattern: /(\d+(?:\.\d+)?)\s+fours?\b/gi },
    { role: 'batter', metric: 'sixes', pattern: /(\d+(?:\.\d+)?)\s+six(?:es)?\b/gi },
    {
      role: 'batter',
      metric: 'strikeRate',
      pattern: /strike\s*rate(?:\s+of)?\s+(\d+(?:\.\d+)?)/gi,
    },
    { role: 'bowler', metric: 'wickets', pattern: /(\d+(?:\.\d+)?)\s+wickets?\b/gi },
    { role: 'bowler', metric: 'overs', pattern: /(\d+(?:\.\d+)?)\s+overs?\b/gi },
    {
      role: 'batter',
      metric: 'runs',
      pattern: /\b(?:scored|made|hit|struck)\s+(\d+(?:\.\d+)?)\s+(?:off|from)\s+\d+(?:\s+balls?)?\b/gi,
    },
    {
      role: 'batter',
      metric: 'runs',
      pattern: /(\d+(?:\.\d+)?)\s+runs?\b/gi,
      ambiguousRole: true,
    },
    {
      role: 'bowler',
      metric: 'economy',
      pattern: /economy(?:\s+rate)?(?:\s+of)?\s+(\d+(?:\.\d+)?)/gi,
    },
  ];
  const verified = [];

  for (const definition of definitions) {
    for (const match of text.matchAll(definition.pattern)) {
      const metricStart = match.index;
      const metricEnd = metricStart + match[0].length;
      let clauseStart = 0;
      let clauseEnd = text.length;
      for (const boundary of text.matchAll(/[!?;]|\.(?=\s)/g)) {
        if (
          boundary[0] === '.' &&
          /(?:^|\s)[a-z]\.$/i.test(text.slice(0, boundary.index + 1))
        ) {
          continue;
        }
        if (boundary.index < metricStart) clauseStart = boundary.index + 1;
        else if (boundary.index >= metricEnd) {
          clauseEnd = boundary.index;
          break;
        }
      }

      const nearby = mentions
        .filter((mention) => mention.start >= clauseStart && mention.end <= clauseEnd)
        .map((mention) => ({
          ...mention,
          distance:
            mention.end <= metricStart
              ? metricStart - mention.end
              : mention.start >= metricEnd
                ? mention.start - metricEnd
                : 0,
        }));
      if (nearby.length === 0) continue;
      const closestDistance = Math.min(...nearby.map((mention) => mention.distance));
      const closest = nearby.filter((mention) => mention.distance === closestDistance);
      const metricToken = match[1];
      const metricValue = Number(metricToken);

      let role = definition.role;
      if (definition.ambiguousRole) {
        const reference = closest[0];
        const roleContext =
          (reference.start < metricStart
            ? text.slice(reference.end, metricStart)
            : text.slice(metricEnd, reference.start)) +
          ' ' +
          text.slice(Math.max(clauseStart, reference.start - 18), reference.start);
        if (/\b(conced(?:e|es|ed|ing)|bowler|bowling)\b/i.test(roleContext)) {
          role = 'bowler';
        } else if (/\b(score(?:s|d|ing)?|made|hit|batter|batsman|batting)\b/i.test(roleContext)) {
          role = 'batter';
        } else {
          const roles = new Set(closest.map((mention) => mention.record.role));
          if (roles.size !== 1) {
            return { valid: false, inventedToken: metricToken, verified };
          }
          role = [...roles][0];
        }
      }

      const roleMatches = closest.filter((mention) => mention.record.role === role);
      if (roleMatches.length === 0) {
        return { valid: false, inventedToken: metricToken, verified };
      }
      const playerIdentities = new Set(
        roleMatches.map((mention) => mention.record.player.name.toLowerCase())
      );
      if (playerIdentities.size > 1) {
        return { valid: false, inventedToken: metricToken, verified };
      }

      const inningsMatches = [
        ...[...text.slice(clauseStart, clauseEnd).matchAll(/\b(?:(1st|first)|(2nd|second))\s+innings\b|\binnings\s*#?\s*(1|2)\b/gi)].map(
          (m) => ({
            innings: m[1] || m[3] === '1' ? 1 : 2,
            pos: clauseStart + m.index,
            dist: Math.abs(clauseStart + m.index - metricStart),
          })
        ),
      ].sort((a, b) => a.dist - b.dist);
      const inningsHint = inningsMatches[0]?.innings ?? null;
      const scopedMatches =
        inningsHint !== null
          ? roleMatches.filter((mention) => Number(mention.record.player.innings) === inningsHint)
          : roleMatches;
      if (scopedMatches.length === 0) {
        return { valid: false, inventedToken: metricToken, verified };
      }

      const metric = definition.ambiguousRole
        ? role === 'bowler'
          ? 'runsConceded'
          : 'runs'
        : definition.metric;
      const targetMatches = scopedMatches.filter((mention) => mention.record.isTarget);
      const candidates =
        inningsHint !== null || targetMatches.length === 0 ? scopedMatches : targetMatches;
      const matched = candidates.some((mention) => {
        const expected = mention.record.player[metric];
        return (
          expected !== undefined &&
          expected !== null &&
          expected !== '' &&
          Number.isFinite(Number(expected)) &&
          metricValue === Number(expected)
        );
      });
      if (!matched) {
        return { valid: false, inventedToken: metricToken, verified };
      }
      verified.push(metricValue);
      if (inningsHint !== null) verified.push(inningsHint);
    }
  }

  return { valid: true, verified };
}

export function verifyNoInventedNumbers(aiAnswer, factsPayload, draft, allFacts = null) {
  const allowed = new Set();
  collectAllowedNumberValues(factsPayload, allowed);
  collectAllowedNumberValues(draft, allowed);

  const textLower = String(aiAnswer || '').toLowerCase();
  const batter = factsPayload?.batter || factsPayload?.topBatter;
  const bowler = factsPayload?.bowler || factsPayload?.topBowler;
  const records = [];
  for (const [role, players] of [
    ['batter', allFacts?.batters],
    ['bowler', allFacts?.bowlers],
    ['batter', batter ? [batter] : []],
    ['bowler', bowler ? [bowler] : []],
  ]) {
    for (const player of Array.isArray(players) ? players : []) {
      if (!player || typeof player.name !== 'string' || !player.name.trim()) continue;
      const existingIndex = records.findIndex(
        (record) =>
          record.role === role &&
          record.player.name.toLowerCase() === player.name.toLowerCase() &&
          record.player.innings === player.innings
      );
      const record = {
        role,
        player,
        isTarget: player === batter || player === bowler,
      };
      if (existingIndex === -1) records.push(record);
      else if (record.isTarget) records[existingIndex] = record;
    }
  }

  const playerMetrics = collectPlayerMetricMatches(textLower, records);
  if (!playerMetrics.valid) {
    return { valid: false, inventedToken: playerMetrics.inventedToken };
  }
  for (const value of playerMetrics.verified) allowed.add(value);

  for (const token of extractNumbers(aiAnswer)) {
    if (!allowed.has(Number(token))) {
      return { valid: false, inventedToken: token };
    }
  }

  return { valid: true, inventedToken: null };
}

export async function answerMatchQuestion(matchId, question, options = {}) {
  const history = normalizeConversationHistory(options.history);
  const intent = classifyQuestion(question, history);
  const aiFn = options.aiFn || generateText;

  if (intent === 'general') {
    return {
      answer: REFUSAL_MESSAGE,
      grounded: true,
      source: 'refusal',
    };
  }

  const normalizedId = String(matchId || '').toLowerCase();
  const match =
    options.match || (await Match.findOne({ matchId: normalizedId }));

  if (!match) {
    const err = new Error(`Match '${normalizedId}' not found`);
    err.status = 404;
    throw err;
  }

  const balls =
    options.balls ||
    (await Ball.find({ matchId: normalizedId, cycleId: match.cycleId })
      .sort({ seq: 1 })
      .lean());

  const facts = computeMatchFacts(match, balls);
  let plan = buildAnswerPlan(question, facts);

  if (!plan.answerable && FOLLOW_UP_QUESTION_RE.test(String(question || '').trim())) {
    const previousMatchQuestion = findMatchContextQuestion(history);
    if (previousMatchQuestion) {
      const contextPlan = buildAnswerPlan(previousMatchQuestion, facts);
      if (contextPlan.answerable) plan = contextPlan;
    }
  }

  if (!plan.answerable) {
    return {
      answer: plan.refusal,
      grounded: true,
      source: 'refusal',
    };
  }

  const aiAvailable = options.aiFn ? true : isAiConfigured();

  if (aiAvailable) {
    try {
      const aiRaw = await aiFn({
        systemPrompt:
          'You are "Ask the Match" for Krikbuzz Live. Word an accurate, concise 1-2 sentence answer using ONLY the verified facts JSON provided. STRICT RULES: (1) NEVER invent, round differently, or introduce any number not present in the facts JSON. (2) If the facts JSON does not answer the question, state clearly that the stored match data cannot answer it. Conversation history may resolve follow-up references but is not a source of verified facts.',
        prompt: `${conversationPrompt(history)}Question: ${question}\nVerified facts JSON:\n${JSON.stringify(plan.factsPayload)}\nVerified summary: ${plan.draft}`,
        timeoutMs: options.timeoutMs || 3500,
      });

      console.info('[AskMatch] AI provider returned a response.');

      const cleaned = String(aiRaw || '').replace(/\s+/g, ' ').trim();

      if (cleaned) {
        const check = verifyNoInventedNumbers(cleaned, plan.factsPayload, plan.draft, facts);

        if (check.valid) {
          console.info('[AskMatch] AI response passed verification.');

          return {
            answer: cleaned,
            grounded: true,
            source: 'ai',
          };
        }

        console.warn('[AskMatch] AI response failed numeric verification.');
      } else {
        console.warn('[AskMatch] AI returned an empty response.');
      }
    } catch (err) {
      console.error('[AskMatch] AI provider failed:', err?.message || err);
    }
  }

  return {
    answer: plan.draft,
    grounded: true,
    source: 'facts',
  };
}
