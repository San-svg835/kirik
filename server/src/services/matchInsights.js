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
  const parts = [];
  if (inn1) parts.push(`${inn1.battingTeam} ${inn1.runs}/${inn1.wickets} (${inn1.overs} ov)`);
  if (inn2) parts.push(`${inn2.battingTeam} ${inn2.runs}/${inn2.wickets} (${inn2.overs} ov)`);

  return {
    title: `${match.teamA?.name || 'Team A'} vs ${match.teamB?.name || 'Team B'} — Review`,
    summary: parts.length ? `${parts.join(' · ')}. ${match.statusText || ''}`.trim() : 'Insufficient data for match review.',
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
