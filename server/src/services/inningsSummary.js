import { Ball } from '../models/Ball.js';
import { InningsSummary } from '../models/InningsSummary.js';
import { computeMatchFacts } from './askMatch.js';
import { generateText, isAiConfigured } from './ai/index.js';

function toPlain(doc) {
  if (!doc) return null;
  if (typeof doc.toObject === 'function') return doc.toObject({ getters: false, virtuals: false });
  return { ...doc };
}

export function buildInningsHighlightFacts(match, inningsBalls, inningsNumber) {
  const plainScores = (Array.isArray(match.scores) ? match.scores : []).map((s) => {
    const p = toPlain(s);
    if (p && p.extras) p.extras = toPlain(p.extras);
    return p;
  });
  const score = plainScores.find((s) => s.innings === inningsNumber) || {
    innings: inningsNumber,
    battingTeam: inningsNumber === 1 ? match.teamA?.shortName : match.teamB?.shortName,
    bowlingTeam: inningsNumber === 1 ? match.teamB?.shortName : match.teamA?.shortName,
    runs: 0,
    wickets: 0,
    overs: '0.0',
    runRate: 0,
    extras: { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 },
  };

  const facts = computeMatchFacts({ ...toPlain(match), scores: [score], innings: inningsNumber }, inningsBalls);
  return {
    innings: inningsNumber,
    battingTeam: score.battingTeam || 'BAT',
    bowlingTeam: score.bowlingTeam || 'BOWL',
    runs: score.runs || 0,
    wickets: score.wickets || 0,
    overs: score.overs || '0.0',
    runRate: score.runRate || 0,
    fours: facts.fours,
    sixes: facts.sixes,
    totalBoundaries: facts.totalBoundaries,
    extrasTotal: score.extras?.total || 0,
    topBatter: facts.topBatter,
    topBowler: facts.topBowler,
    highestScoringOver: facts.highestScoringOver,
  };
}

export function buildTemplateInningsSummary(f) {
  const summaryParts = [
    `${f.battingTeam} closed innings ${f.innings} on ${f.runs}/${f.wickets} from ${f.overs} overs (run rate ${f.runRate})`,
  ];
  if (f.topBatter) {
    summaryParts.push(
      `${f.topBatter.name} led the scoring with ${f.topBatter.runs} from ${f.topBatter.ballsFaced} balls`
    );
  }
  if (f.highestScoringOver) {
    summaryParts.push(
      `the busiest over was over ${f.highestScoringOver.over}, which produced ${f.highestScoringOver.runs}`
    );
  }
  const summary = `${summaryParts.join('; ')}.`;

  const h1 = f.topBatter
    ? `Top scorer: ${f.topBatter.name} made ${f.topBatter.runs} off ${f.topBatter.ballsFaced} balls (${f.topBatter.fours} fours, ${f.topBatter.sixes} sixes).`
    : `Batting total: ${f.runs} runs scored with ${f.totalBoundaries} boundaries (${f.fours} fours, ${f.sixes} sixes).`;

  const h2 = f.topBowler
    ? `Best bowling: ${f.topBowler.name} took ${f.topBowler.wickets} wicket${f.topBowler.wickets === 1 ? '' : 's'} for ${f.topBowler.runsConceded} runs in ${f.topBowler.overs} overs.`
    : `Bowling discipline: ${f.wickets} wicket${f.wickets === 1 ? '' : 's'} fell and ${f.extrasTotal} extras were conceded.`;

  const h3 = f.highestScoringOver
    ? `Biggest over: Over ${f.highestScoringOver.over} produced ${f.highestScoringOver.runs} runs (${f.highestScoringOver.wickets} wicket${f.highestScoringOver.wickets === 1 ? '' : 's'}).`
    : `Boundary count: ${f.fours} fours and ${f.sixes} sixes across ${f.overs} overs.`;

  return {
    summary,
    highlights: [h1, h2, h3],
    source: 'template',
  };
}

export async function generateAndSaveInningsSummary(match, inningsNumber, options = {}) {
  const matchId = String(match.matchId || match.id).toLowerCase();
  const cycleId = match.cycleId || 1;

  const balls =
    options.balls ||
    (await Ball.find({ matchId, cycleId, innings: inningsNumber })
      .sort({ seq: 1 })
      .lean());

  const facts = buildInningsHighlightFacts(match, balls, inningsNumber);
  const template = buildTemplateInningsSummary(facts);

  let summary = template.summary;
  let highlights = template.highlights;
  let source = 'template';

  const aiFn = options.aiFn || generateText;
  const useAi = options.aiFn ? true : isAiConfigured();

  if (useAi) {
    try {
      const raw = await aiFn({
        systemPrompt:
          'You are an experienced cricket match summarizer. Write a lively, clear one-sentence recap and exactly three concise turning-point highlights. Use ONLY the supplied innings facts: never invent a wicket, run, partnership, player performance, or event. Keep every name and number exactly grounded in the JSON. Return strict JSON: {"summary":"one sentence","highlights":["point 1","point 2","point 3"]}.',
        prompt: `Innings facts JSON:\n${JSON.stringify(facts)}`,
        timeoutMs: options.timeoutMs || 4000,
      });
      const jsonMatch = String(raw || '').match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (
          typeof parsed.summary === 'string' &&
          parsed.summary.trim() &&
          Array.isArray(parsed.highlights) &&
          parsed.highlights.length === 3 &&
          parsed.highlights.every((h) => typeof h === 'string' && h.trim())
        ) {
          summary = parsed.summary.trim();
          highlights = parsed.highlights.map((h) => h.trim());
          source = 'ai';
        }
      }
    } catch {
      // Fallback to verified deterministic summary & 3 highlights
    }
  }

  const doc = await InningsSummary.findOneAndUpdate(
    { matchId, cycleId, innings: inningsNumber },
    {
      matchId,
      cycleId,
      innings: inningsNumber,
      battingTeam: facts.battingTeam,
      bowlingTeam: facts.bowlingTeam,
      runs: facts.runs,
      wickets: facts.wickets,
      overs: facts.overs,
      runRate: facts.runRate,
      summary,
      highlights,
      source,
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  return typeof doc.toPublicJSON === 'function'
    ? doc.toPublicJSON()
    : {
        type: 'innings_summary',
        id: String(doc._id || `${matchId}-${cycleId}-${inningsNumber}`),
        matchId,
        cycleId,
        innings: inningsNumber,
        battingTeam: facts.battingTeam,
        bowlingTeam: facts.bowlingTeam,
        runs: facts.runs,
        wickets: facts.wickets,
        overs: facts.overs,
        runRate: facts.runRate,
        summary,
        highlights,
        source,
        createdAt: doc.createdAt || new Date(),
      };
}
