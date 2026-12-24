import { calculateRunRate, formatOvers } from './scoring.js';
import { generateCompletedDemo } from './generatedCompletedDemo.js';

function formatDismissal(dismissal) {
  if (!dismissal) return 'not out';
  const { kind, bowler, fielder } = dismissal;
  if (!kind || kind === 'out') return 'dismissal details not recorded';
  if (kind === 'caught') return fielder ? `c ${fielder} b ${bowler}` : 'caught (fielder not recorded)';
  if (kind === 'bowled') return bowler ? `b ${bowler}` : 'bowled';
  if (kind === 'lbw') return bowler ? `lbw b ${bowler}` : 'lbw';
  if (kind === 'stumped') return fielder ? `st ${fielder} b ${bowler}` : 'stumped (fielder not recorded)';
  if (kind === 'runout') return fielder ? `run out (${fielder})` : 'run out';
  return kind;
}

export function buildScorecardAndAnalytics(match, balls = []) {
  const sortedBalls = [...balls].sort((a, b) => a.seq - b.seq);
  const isCompleted = match.status === 'completed' || match.phase === 'completed';
  const hasStoredScoreData = (match.scores || []).some(
    (score) =>
      Number(score.runs || 0) > 0 ||
      Number(score.wickets || 0) > 0 ||
      Number(score.legalBalls || 0) > 0 ||
      Number(score.extras?.total || 0) > 0
  );
  if (isCompleted && sortedBalls.length === 0 && !hasStoredScoreData) {
    const generated = generateCompletedDemo(match);
    const generatedScorecard = buildScorecardAndAnalytics(
      {
        ...match,
        statusText: '',
        scores: [],
        playerOfTheMatch: match.playerOfTheMatch || generated.playerOfTheMatch,
      },
      generated.balls
    );
    return {
      ...generatedScorecard,
      isGeneratedDemoData: true,
      completedSummary: {
        ...generatedScorecard.completedSummary,
        isGeneratedDemoData: true,
      },
    };
  }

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
    const bowlerOversMap = new Map();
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
        maidens: 0,
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        economy: 0,
      };
      if (isLegal) bwStat.legalBalls += 1;
      bwStat.overs = formatOvers(bwStat.legalBalls);
      const bowlerExtras = extrasType === 'wide' || extrasType === 'noball' ? extrasRuns : 0;
      const ballBowlerRuns = runsOffBat + bowlerExtras;
      bwStat.runsConceded += ballBowlerRuns;
      if (extrasType === 'wide') bwStat.wides += 1;
      if (extrasType === 'noball') bwStat.noBalls += 1;
      if (ball.isWicket && ball.wicket?.kind !== 'runout') {
        bwStat.wickets += 1;
      }
      bwStat.economy = calculateRunRate(bwStat.runsConceded, bwStat.legalBalls);
      bowlersMap.set(ball.bowler, bwStat);

      const bwOverKey = `${ball.bowler}::${ball.over}`;
      const bwOver = bowlerOversMap.get(bwOverKey) || { bowler: ball.bowler, legalBalls: 0, runsConceded: 0 };
      if (isLegal) bwOver.legalBalls += 1;
      bwOver.runsConceded += ballBowlerRuns;
      bowlerOversMap.set(bwOverKey, bwOver);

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
        const dismissal = {
          kind: ball.wicket?.kind || 'out',
          bowler: ball.wicket?.kind === 'runout' ? null : ball.bowler || null,
          fielder: ball.wicket?.fielder || null,
        };
        const outStat = battersMap.get(outName);
        if (outStat) {
          outStat.isOut = true;
          outStat.dismissalText = formatDismissal(dismissal);
          outStat.dismissal = dismissal;
        }
        fallOfWickets.push({
          wicketNumber: wickets,
          score: runs,
          overs: formatOvers(legalBalls),
          batterOut: outName,
          dismissalText: formatDismissal(dismissal),
          dismissal,
        });
        currentPartnership.active = false;
        partnerships.push(currentPartnership);
        currentPartnership = null;
      }
    }

    if (currentPartnership) {
      partnerships.push(currentPartnership);
    }

    for (const bwOver of bowlerOversMap.values()) {
      if (bwOver.legalBalls === 6 && bwOver.runsConceded === 0) {
        const bw = bowlersMap.get(bwOver.bowler);
        if (bw) bw.maidens += 1;
      }
    }

    const overByOver = [...oversMap.values()].sort((a, b) => a.over - b.over);
    const recordedExtras = scoreSnap?.extras || {};
    const hasBallByBallData = innBalls.length > 0;
    const inningsRuns = hasBallByBallData ? runs : Number(scoreSnap?.runs || 0);
    const inningsWickets = hasBallByBallData ? wickets : Number(scoreSnap?.wickets || 0);
    const inningsLegalBalls = hasBallByBallData
      ? legalBalls
      : Number(scoreSnap?.legalBalls || 0);

    return {
      innings: inn,
      battingTeam,
      bowlingTeam,
      total: {
        runs: inningsRuns,
        wickets: inningsWickets,
        legalBalls: inningsLegalBalls,
        overs: hasBallByBallData ? formatOvers(legalBalls) : scoreSnap?.overs || formatOvers(inningsLegalBalls),
        runRate: hasBallByBallData
          ? calculateRunRate(runs, legalBalls)
          : Number(scoreSnap?.runRate || 0),
        extras: hasBallByBallData
          ? extras
          : {
              wides: Number(recordedExtras.wides || 0),
              noBalls: Number(recordedExtras.noBalls || 0),
              byes: Number(recordedExtras.byes || 0),
              legByes: Number(recordedExtras.legByes || 0),
              total: Number(recordedExtras.total || 0),
            },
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

  const completedSummary = isCompleted
    ? buildCompletedMatchSummary(match, inningsData, sortedBalls)
    : null;

  return {
    matchId: match.matchId || match.id,
    cycleId: match.cycleId || 1,
    title: match.title || '',
    status: match.status || 'live',
    phase: match.phase || 'playing',
    statusText: match.statusText || '',
    venue: match.venue || '',
    competition: match.competition || '',
    format: match.format || 'T20',
    teamA: match.teamA || null,
    teamB: match.teamB || null,
    playerOfTheMatch: match.playerOfTheMatch || null,
    innings: inningsData,
    completedSummary,
  };
}

function buildCompletedMatchSummary(match, inningsData, sortedBalls) {
  if (!sortedBalls.length && inningsData.length === 0) {
    return {
      resultText: match.statusText || 'Match completed. No ball-by-ball events recorded.',
      winningTeam: null,
      highlights: [],
      playerOfTheMatch: match.playerOfTheMatch?.name
        ? {
            ...match.playerOfTheMatch,
            contribution:
              match.playerOfTheMatch.contribution ||
              recordedPlayerContribution(match.playerOfTheMatch.name, inningsData),
          }
        : null,
    };
  }

  let winningTeam = null;
  let resultText = match.statusText || '';
  const hasSpecificResult =
    resultText && !/^(?:match\s+)?completed[.!]?$/i.test(resultText.trim());
  if (inningsData.length >= 2) {
    const inn1 = inningsData[0];
    const inn2 = inningsData[1];
    if (inn1.total.runs > inn2.total.runs) {
      winningTeam = inn1.battingTeam;
      if (!hasSpecificResult) {
        resultText = `${inn1.battingTeam} won by ${inn1.total.runs - inn2.total.runs} runs`;
      }
    } else if (inn2.total.runs > inn1.total.runs) {
      winningTeam = inn2.battingTeam;
      if (!hasSpecificResult) {
        resultText = `${inn2.battingTeam} won by ${10 - inn2.total.wickets} wickets`;
      }
    } else {
      resultText = hasSpecificResult ? resultText : `Scores level at ${inn1.total.runs}`;
    }
  } else if (inningsData.length === 1 && !hasSpecificResult) {
    const inn1 = inningsData[0];
    resultText = `${inn1.battingTeam} finished on ${inn1.total.runs}/${inn1.total.wickets} (${inn1.total.overs} ov)`;
  }

  // Collect candidate real events from recorded balls & innings
  const candidates = [];

  // 1. Best over (match-changing over)
  const allOvers = inningsData.flatMap((inn) =>
    inn.overByOver.map((o) => ({ ...o, innings: inn.innings, battingTeam: inn.battingTeam }))
  );
  allOvers.sort((a, b) => b.runs - a.runs || b.wickets - a.wickets);
  if (allOvers[0] && allOvers[0].runs > 0) {
    const topOver = allOvers[0];
    candidates.push({
      type: 'over',
      title: `Match-Changing Over — Innings ${topOver.innings}, Over ${topOver.displayOver}`,
      description: `${topOver.battingTeam} scored ${topOver.runs} runs${topOver.wickets ? ` (${topOver.wickets} wkt)` : ''} in over ${topOver.displayOver} (${topOver.balls.join(' ')}).`,
    });
  }

  // 2. Highest partnership
  const allPartnerships = inningsData.flatMap((inn) =>
    inn.partnerships.map((p) => ({ ...p, innings: inn.innings, battingTeam: inn.battingTeam }))
  );
  allPartnerships.sort((a, b) => b.runs - a.runs);
  if (allPartnerships[0] && allPartnerships[0].runs > 0) {
    const topP = allPartnerships[0];
    candidates.push({
      type: 'partnership',
      title: `Major Partnership — ${topP.runs} Runs (${topP.balls} Balls)`,
      description: `${topP.batters.join(' & ')} (${topP.battingTeam}) put on ${topP.runs} runs for wicket #${topP.wicketNumber} in Innings ${topP.innings}.`,
    });
  }

  // 3. Crucial wicket (prefer top-scoring dismissed batter)
  const allFow = inningsData.flatMap((inn) => {
    const batterRunsMap = new Map(inn.batting.map((b) => [b.name, b]));
    return inn.fallOfWickets.map((f) => ({
      ...f,
      innings: inn.innings,
      battingTeam: inn.battingTeam,
      batterStats: batterRunsMap.get(f.batterOut) || null,
    }));
  });
  allFow.sort((a, b) => (b.batterStats?.runs || 0) - (a.batterStats?.runs || 0) || a.wicketNumber - b.wicketNumber);
  if (allFow[0]) {
    const topW = allFow[0];
    const statText = topW.batterStats ? ` (${topW.batterStats.runs} off ${topW.batterStats.balls})` : '';
    candidates.push({
      type: 'wicket',
      title: `Crucial Wicket — ${topW.batterOut}${statText}`,
      description: `${topW.batterOut} was dismissed (${topW.dismissalText}) at ${topW.score}/${topW.wicketNumber} (${topW.overs} ov) in Innings ${topW.innings}.`,
    });
  }

  // Fallback real events if fewer than 3 candidates exist
  if (candidates.length < 3 && allOvers[1] && allOvers[1].runs > 0) {
    const secondOver = allOvers[1];
    candidates.push({
      type: 'over',
      title: `Key Over — Innings ${secondOver.innings}, Over ${secondOver.displayOver}`,
      description: `${secondOver.battingTeam} added ${secondOver.runs} runs in over ${secondOver.displayOver} (${secondOver.balls.join(' ')}).`,
    });
  }
  if (candidates.length < 3 && allFow[1]) {
    const secondW = allFow[1];
    candidates.push({
      type: 'wicket',
      title: `Key Breakthrough — ${secondW.batterOut}`,
      description: `${secondW.batterOut} dismissed (${secondW.dismissalText}) at ${secondW.score}/${secondW.wicketNumber} (${secondW.overs} ov).`,
    });
  }

  if (candidates.length < 3) {
    const notableBalls = sortedBalls
      .filter((ball) => ball.isWicket || Number(ball.runsOffBat || 0) === 4 || Number(ball.runsOffBat || 0) === 6)
      .sort((a, b) => {
        const importance = (ball) => (ball.isWicket ? 100 : Number(ball.runsOffBat || 0));
        return importance(b) - importance(a) || a.seq - b.seq;
      });

    for (const ball of notableBalls) {
      if (candidates.length >= 3) break;
      const dismissal = ball.isWicket
        ? formatDismissal({
            kind: ball.wicket?.kind || 'out',
            bowler: ball.wicket?.kind === 'runout' ? null : ball.bowler,
            fielder: ball.wicket?.fielder || null,
          })
        : '';
      const batterOut = ball.wicket?.batterOut || ball.batter;
      const isBoundary = !ball.isWicket;
      candidates.push({
        type: isBoundary ? 'boundary' : 'delivery',
        title: isBoundary
          ? `${ball.runsOffBat}-Run Boundary — ${ball.batter}`
          : `Wicket — ${batterOut}`,
        description: isBoundary
          ? `${ball.batter} scored ${ball.runsOffBat} off ${ball.bowler} (delivery ${ball.seq}).`
          : `${batterOut} was dismissed (${dismissal}) by delivery ${ball.seq}.`,
      });
    }
  }

  const highlights = candidates.slice(0, 3);

  const playerOfTheMatch = match.playerOfTheMatch?.name
    ? {
        ...match.playerOfTheMatch,
        contribution:
          match.playerOfTheMatch.contribution ||
          recordedPlayerContribution(match.playerOfTheMatch.name, inningsData),
      }
    : null;

  return {
    resultText,
    winningTeam,
    highlights,
    playerOfTheMatch,
  };
}

function recordedPlayerContribution(playerName, inningsData) {
  const contributions = [];
  for (const inn of inningsData) {
    const batting = inn.batting.find((batter) => batter.name === playerName);
    if (batting) {
      contributions.push(
        `Batting: ${batting.runs} off ${batting.balls} balls (${batting.fours} fours, ${batting.sixes} sixes, SR ${batting.strikeRate})`
      );
    }

    const bowling = inn.bowling.find((bowler) => bowler.name === playerName);
    if (bowling) {
      contributions.push(
        `Bowling: ${bowling.overs} overs, ${bowling.maidens} maidens, ${bowling.runsConceded} runs, ${bowling.wickets} wickets`
      );
    }
  }
  return contributions.length
    ? contributions.join(' · ')
    : 'Performance details are not available in recorded ball-by-ball data.';
}
