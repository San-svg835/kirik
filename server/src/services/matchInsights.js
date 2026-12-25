import { calculateRunRate } from './scoring.js';

export function buildMatchEstimates(match, balls = []) {
  const inn = match.innings || 1;
  const oversLimit = match.oversLimit || 20;
  const score = (match.scores || []).find((s) => s.innings === inn) || {
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    runRate: 0,
  };

  const totalBalls = oversLimit * 6;
  const ballsRemaining = Math.max(0, totalBalls - (score.legalBalls || 0));
  const currentRr = score.runRate || calculateRunRate(score.runs || 0, score.legalBalls || 0);

  // Simple transparent heuristic estimates — explicitly NOT a trained ML model
  const baselineRr = currentRr > 0 ? currentRr : 7.5;
  const projectedTotal = Math.round((score.runs || 0) + (baselineRr * ballsRemaining) / 6);
  const nextOverRunsEstimate = Number(baselineRr.toFixed(1));

  const recentBalls = [...balls].slice(-12);
  const recentWickets = recentBalls.filter((b) => b.isWicket).length;
  const recentBoundaries = recentBalls.filter(
    (b) => b.runsOffBat === 4 || b.runsOffBat === 6
  ).length;
  const sampleSize = recentBalls.length || 1;

  const wicketProbabilityPct = Math.min(45, Math.max(5, Math.round((recentWickets / sampleSize) * 100) || 12));
  const boundaryProbabilityPct = Math.min(60, Math.max(10, Math.round((recentBoundaries / sampleSize) * 100) || 22));

  let teamAWinProb = 50;
  if (inn === 2 && match.target) {
    const runsNeeded = Math.max(0, match.target - (score.runs || 0));
    const reqRr = ballsRemaining > 0 ? (runsNeeded * 6) / ballsRemaining : 99;
    const diff = reqRr - baselineRr;
    teamAWinProb = Math.min(95, Math.max(5, Math.round(50 + diff * 8)));
  }

  return {
    isEstimate: true,
    label: 'Estimate (heuristic formula — not a trained ML model)',
    innings: inn,
    nextOverRuns: nextOverRunsEstimate,
    projectedInningsTotal: projectedTotal,
    wicketProbabilityPct,
    boundaryProbabilityPct,
    winProbability: {
      [match.teamA?.shortName || 'teamA']: teamAWinProb,
      [match.teamB?.shortName || 'teamB']: 100 - teamAWinProb,
    },
    accuracyTracking: {
      samplesEvaluated: 0,
      status: 'Insufficient data',
    },
  };
}

export function buildMatchPreview(match) {
  return {
    title: `${match.teamA?.name || 'Team A'} vs ${match.teamB?.name || 'Team B'} — Preview`,
    summary: `Scheduled as a ${match.oversLimit || 20}-over ${match.format || 'T20'} contest in ${match.competition || 'Krikbuzz Live'}.`,
    isEstimate: true,
  };
}

export function buildMatchReview(match) {
  const inn1 = (match.scores || []).find((s) => s.innings === 1);
  const inn2 = (match.scores || []).find((s) => s.innings === 2);
  const scores = [inn1, inn2]
    .filter(Boolean)
    .map((score) => `${score.battingTeam} ${score.runs}/${score.wickets} (${score.overs} ov)`);
  let summary = 'No scorecard data has been recorded for this match yet.';

  if (match.phase === 'completed' || match.status === 'completed') {
    const result = match.statusText || 'Match completed.';
    summary = scores.length
      ? `${result} Final scores: ${scores.join(' · ')}.`
      : result;
  } else if (match.innings === 2 && inn2 && match.target) {
    const ballsRemaining = Math.max(
      0,
      (match.oversLimit || 20) * 6 - Number(inn2.legalBalls || 0)
    );
    const runsNeeded = Math.max(0, match.target - Number(inn2.runs || 0));
    summary = `${inn2.battingTeam} are ${inn2.runs}/${inn2.wickets} after ${inn2.overs} overs; ${runsNeeded} needed from ${ballsRemaining} balls to reach ${match.target}.`;
  } else if (inn1) {
    summary =
      match.innings === 2
        ? `${inn1.battingTeam} posted ${inn1.runs}/${inn1.wickets} in ${inn1.overs} overs (run rate ${inn1.runRate}).`
        : `${inn1.battingTeam} are ${inn1.runs}/${inn1.wickets} after ${inn1.overs} overs, scoring at ${inn1.runRate} runs per over.`;
  } else if (match.statusText) {
    summary = match.statusText;
  }

  return {
    title: `${match.teamA?.name || 'Team A'} vs ${match.teamB?.name || 'Team B'} — Review`,
    summary,
    isEstimate: false,
  };
}

export function getDlsStatus() {
  return {
    available: false,
    reason:
      'Verified ICC DLS resource tables are not bundled in this repository. No invented formula is used; please supply official resource tables to enable DLS calculations.',
  };
}
