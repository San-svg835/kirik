import { calculateRunRate, formatOvers } from './scoring.js';

function formatDismissal(dismissal) {
  if (!dismissal) return 'not out';
  const { kind, bowler, fielder } = dismissal;
  if (kind === 'caught') return fielder ? `c ${fielder} b ${bowler}` : `c & b ${bowler}`;
  if (kind === 'bowled') return `b ${bowler}`;
  if (kind === 'lbw') return `lbw b ${bowler}`;
  if (kind === 'stumped') return fielder ? `st ${fielder} b ${bowler}` : `st b ${bowler}`;
  if (kind === 'runout') return fielder ? `run out (${fielder})` : 'run out';
  return `${kind} b ${bowler}`;
}

export function buildScorecardAndAnalytics(match, balls = []) {
  const sortedBalls = [...balls].sort((a, b) => a.seq - b.seq);
  const inningsNumbers = [1, 2].filter(
    (inn) =>
      sortedBalls.some((b) => b.innings === inn) ||
      (Array.isArray(match.scores) && match.scores.some((s) => s.innings === inn))
  );

  const inningsData = inningsNumbers.map((inn) => {
    const innBalls = sortedBalls.filter((b) => b.innings === inn);
    const scoreSnap = (match.scores || []).find((s) => s.innings === inn);
    const battingTeam =
      scoreSnap?.battingTeam || (inn === 1 ? match.teamA?.shortName : match.teamB?.shortName) || 'BAT';
    const bowlingTeam =
      scoreSnap?.bowlingTeam || (inn === 1 ? match.teamB?.shortName : match.teamA?.shortName) || 'BOWL';

    const battersMap = new Map();
    const bowlersMap = new Map();
    const fallOfWickets = [];
    const partnerships = [];
    const oversMap = new Map();
    const wagonWheelPoints = [];
    const pitchMapPoints = [];

    let currentPartnership = null;
    let legalBalls = 0;
    let runs = 0;
    let wickets = 0;
    const extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 };

    for (const ball of innBalls) {
      const extrasType = ball.extras?.type || 'none';
      const extrasRuns = Number(ball.extras?.runs || 0);
      const runsOffBat = Number(ball.runsOffBat || 0);
      const totalRuns = Number(ball.runs ?? runsOffBat + extrasRuns);
      const isLegal =
        ball.isLegal !== undefined
          ? Boolean(ball.isLegal)
          : extrasType !== 'wide' && extrasType !== 'noball';

      runs += totalRuns;
      if (isLegal) legalBalls += 1;
      if (extrasType === 'wide') extras.wides += extrasRuns;
      if (extrasType === 'noball') extras.noBalls += extrasRuns;
      if (extrasType === 'bye') extras.byes += extrasRuns;
      if (extrasType === 'legbye') extras.legByes += extrasRuns;
      extras.total += extrasRuns;

      // Batter stats
      const bStat = battersMap.get(ball.batter) || {
        name: ball.batter,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissalText: 'not out',
      };
      bStat.runs += runsOffBat;
      if (extrasType !== 'wide') bStat.balls += 1;
      if (runsOffBat === 4) bStat.fours += 1;
      if (runsOffBat === 6) bStat.sixes += 1;
      bStat.strikeRate =
        bStat.balls > 0 ? Number(((bStat.runs * 100) / bStat.balls).toFixed(2)) : 0;
      battersMap.set(ball.batter, bStat);

      // Track current partnership
      if (!currentPartnership) {
        currentPartnership = {
          wicketNumber: wickets + 1,
          batters: [ball.batter],
          runs: 0,
          balls: 0,
          active: true,
        };
      } else if (!currentPartnership.batters.includes(ball.batter) && currentPartnership.batters.length < 2) {
        currentPartnership.batters.push(ball.batter);
      }
      currentPartnership.runs += totalRuns;
      if (isLegal) currentPartnership.balls += 1;

      // Bowler stats
      const bwStat = bowlersMap.get(ball.bowler) || {
        name: ball.bowler,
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
      bowlersMap.set(ball.bowler, bwStat);

      // Over-by-over
      const ov = oversMap.get(ball.over) || {
        over: ball.over,
        displayOver: ball.over + 1,
        runs: 0,
        wickets: 0,
        balls: [],
        cumulativeRuns: 0,
        cumulativeWickets: 0,
        runRate: 0,
      };
      ov.runs += totalRuns;
      if (ball.isWicket) ov.wickets += 1;
      ov.balls.push(
        ball.isWicket
          ? 'W'
          : extrasType === 'wide'
            ? `${totalRuns}Wd`
            : extrasType === 'noball'
              ? `${totalRuns}Nb`
              : String(totalRuns)
      );
      ov.cumulativeRuns = runs;
      ov.cumulativeWickets = wickets + (ball.isWicket ? 1 : 0);
      ov.runRate = calculateRunRate(runs, legalBalls);
      oversMap.set(ball.over, ov);

      // Only include real location data when explicitly stored on the delivery
      const loc = ball.location;
      if (loc && typeof loc.x === 'number' && typeof loc.y === 'number') {
        wagonWheelPoints.push({
          seq: ball.seq,
          batter: ball.batter,
          runsOffBat,
          x: loc.x,
          y: loc.y,
        });
      }
      if (loc && typeof loc.pitchX === 'number' && typeof loc.pitchY === 'number') {
        pitchMapPoints.push({
          seq: ball.seq,
          bowler: ball.bowler,
          isWicket: Boolean(ball.isWicket),
          runs: totalRuns,
          pitchX: loc.pitchX,
          pitchY: loc.pitchY,
        });
      }

      // Wicket & fall of wickets
      if (ball.isWicket) {
        wickets += 1;
        const outName = ball.wicket?.batterOut || ball.batter;
        const outStat = battersMap.get(outName);
        if (outStat) {
          outStat.isOut = true;
          outStat.dismissalText = formatDismissal({
            kind: ball.wicket?.kind || 'out',
            bowler: ball.bowler,
            fielder: ball.wicket?.fielder || null,
          });
        }
        fallOfWickets.push({
          wicketNumber: wickets,
          score: runs,
          overs: formatOvers(legalBalls),
          batterOut: outName,
          dismissalText: formatDismissal({
            kind: ball.wicket?.kind || 'out',
            bowler: ball.bowler,
            fielder: ball.wicket?.fielder || null,
          }),
        });
        currentPartnership.active = false;
        partnerships.push(currentPartnership);
        currentPartnership = null;
      }
    }

    if (currentPartnership) {
      partnerships.push(currentPartnership);
    }

    const overByOver = [...oversMap.values()].sort((a, b) => a.over - b.over);

    return {
      innings: inn,
      battingTeam,
      bowlingTeam,
      total: {
        runs,
        wickets,
        legalBalls,
        overs: formatOvers(legalBalls),
        runRate: calculateRunRate(runs, legalBalls),
        extras,
      },
      batting: [...battersMap.values()],
      bowling: [...bowlersMap.values()],
      partnerships,
      fallOfWickets,
      overByOver,
      runRateSeries: overByOver.map((o) => ({ over: o.displayOver, runRate: o.runRate })),
      wormSeries: overByOver.map((o) => ({
        over: o.displayOver,
        runs: o.cumulativeRuns,
        wickets: o.cumulativeWickets,
      })),
      locationData: {
        hasWagonWheelData: wagonWheelPoints.length > 0,
        wagonWheelPoints,
        hasPitchMapData: pitchMapPoints.length > 0,
        pitchMapPoints,
      },
    };
  });

  return {
    matchId: match.matchId || match.id,
    cycleId: match.cycleId || 1,
    title: match.title || '',
    innings: inningsData,
  };
}
