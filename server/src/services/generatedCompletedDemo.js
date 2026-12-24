import { calculateRunRate, formatOvers } from './scoring.js';

function createRandom(seedText) {
  let seed = 2166136261;
  for (const char of seedText) {
    seed = Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0;
  }
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

export function generateCompletedDemo(match) {
  const random = createRandom(String(match.matchId || match.id || match.title || 'completed-demo'));
  const teamA = match.teamA || {};
  const teamB = match.teamB || {};
  const codeA = teamA.shortName || teamA.name || 'TEAM A';
  const codeB = teamB.shortName || teamB.name || 'TEAM B';
  const usedPlayers = new Map();
  const balls = [];
  let seq = 0;

  for (let innings = 1; innings <= 2; innings += 1) {
    const battingCode = innings === 1 ? codeA : codeB;
    const bowlingCode = innings === 1 ? codeB : codeA;
    const batters = Array.from({ length: 11 }, (_, i) => `${battingCode} Batter ${i + 1}`);
    const bowlers = Array.from({ length: 5 }, (_, i) => `${bowlingCode} Bowler ${i + 1}`);
    let striker = 0;
    let nextBatter = 2;
    let runs = 0;
    let wickets = 0;
    let legalBalls = 0;

    for (let over = 0; over < 5 && wickets < 10; over += 1) {
      const bowler = bowlers[over % bowlers.length];
      let legalInOver = 0;

      while (legalInOver < 6 && wickets < 10) {
        const roll = random();
        const batter = batters[Math.min(striker, batters.length - 1)];
        let isLegal = true;
        let runsOffBat = 0;
        let extras = { type: 'none', runs: 0 };
        let wicket = null;

        if (roll < 0.025) {
          isLegal = false;
          extras = { type: 'wide', runs: 1 };
        } else if (roll < 0.045) {
          isLegal = false;
          extras = { type: 'noball', runs: 1 };
          runsOffBat = Math.floor(random() * 3);
        } else if (roll < 0.065) {
          extras = { type: 'bye', runs: 1 + Math.floor(random() * 2) };
        } else if (roll < 0.08) {
          extras = { type: 'legbye', runs: 1 };
        } else {
          const scoreRoll = random();
          runsOffBat =
            scoreRoll < 0.24 ? 0
              : scoreRoll < 0.49 ? 1
                : scoreRoll < 0.63 ? 2
                  : scoreRoll < 0.67 ? 3
                    : scoreRoll < 0.88 ? 4
                      : 6;
        }

        if (isLegal) {
          legalInOver += 1;
          legalBalls += 1;
          if (extras.type === 'none' && wickets < 9 && random() < 0.055) {
            const kinds = ['bowled', 'caught', 'lbw', 'runout', 'stumped'];
            const kind = kinds[Math.floor(random() * kinds.length)];
            wicket = {
              kind,
              batterOut: batter,
              fielder: ['caught', 'runout', 'stumped'].includes(kind)
                ? `${bowlingCode} Fielder ${1 + Math.floor(random() * 5)}`
                : null,
            };
            runsOffBat = 0;
          }
        }

        const totalRuns = runsOffBat + extras.runs;
        runs += totalRuns;
        if (wicket) wickets += 1;
        const ball = {
          matchId: match.matchId || match.id,
          cycleId: match.cycleId || 1,
          seq: ++seq,
          innings,
          over,
          ballInOver: legalInOver || 1,
          isLegal,
          batter,
          bowler,
          runs: totalRuns,
          runsOffBat,
          extras,
          isWicket: Boolean(wicket),
          wicket,
          commentary: '',
          scoreboard: {
            runs,
            wickets,
            legalBalls,
            overs: formatOvers(legalBalls),
            runRate: calculateRunRate(runs, legalBalls),
          },
        };
        balls.push(ball);
        usedPlayers.set(batter, battingCode);
        usedPlayers.set(bowler, bowlingCode);

        if (wicket) {
          striker = nextBatter;
          nextBatter += 1;
        } else if (totalRuns % 2 === 1) {
          striker = striker === 0 ? 1 : striker === 1 ? 0 : striker;
        }
      }

      if (legalInOver === 6) {
        striker = striker === 0 ? 1 : striker === 1 ? 0 : striker;
      }
    }
  }

  const candidates = [...usedPlayers.entries()];
  const selected = candidates[Math.floor(random() * candidates.length)];
  return {
    balls,
    playerOfTheMatch: selected
      ? { name: selected[0], team: selected[1] }
      : null,
  };
}
