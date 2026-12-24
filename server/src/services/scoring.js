export function isLegalDelivery(extrasType = 'none') {
  return extrasType !== 'wide' && extrasType !== 'noball';
}

export function formatOvers(legalBalls = 0) {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const remainder = safeBalls % 6;
  return `${completedOvers}.${remainder}`;
}

export function calculateRunRate(runs = 0, legalBalls = 0) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function createInitialInningsScore(innings, battingTeam, bowlingTeam) {
  return {
    innings,
    battingTeam,
    bowlingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    extras: {
      wides: 0,
      noBalls: 0,
      byes: 0,
      legByes: 0,
      total: 0,
    },
  };
}

export function applyDeliveryToScore(currentScore, delivery) {
  const extrasType = delivery.extras?.type || 'none';
  const extrasRuns = Number(delivery.extras?.runs || 0);
  const runsOffBat = Number(delivery.runsOffBat || 0);
  const totalRuns = runsOffBat + extrasRuns;
  const isLegal = isLegalDelivery(extrasType);

  const prevExtras = currentScore.extras || {
    wides: 0,
    noBalls: 0,
    byes: 0,
    legByes: 0,
    total: 0,
  };

  const nextExtras = {
    wides: prevExtras.wides + (extrasType === 'wide' ? extrasRuns : 0),
    noBalls: prevExtras.noBalls + (extrasType === 'noball' ? extrasRuns : 0),
    byes: prevExtras.byes + (extrasType === 'bye' ? extrasRuns : 0),
    legByes: prevExtras.legByes + (extrasType === 'legbye' ? extrasRuns : 0),
    total: prevExtras.total + extrasRuns,
  };

  const nextRuns = (currentScore.runs || 0) + totalRuns;
  const nextWickets = (currentScore.wickets || 0) + (delivery.isWicket ? 1 : 0);
  const nextLegalBalls = (currentScore.legalBalls || 0) + (isLegal ? 1 : 0);

  return {
    ...currentScore,
    runs: nextRuns,
    wickets: nextWickets,
    legalBalls: nextLegalBalls,
    overs: formatOvers(nextLegalBalls),
    runRate: calculateRunRate(nextRuns, nextLegalBalls),
    extras: nextExtras,
  };
}

export function getOverAndBall(legalBallsBefore, isLegal) {
  const over = Math.floor(legalBallsBefore / 6);
  const ballInOver = isLegal ? (legalBallsBefore % 6) + 1 : legalBallsBefore % 6;
  return { over, ballInOver };
}

export function shouldEndInnings(score, oversLimit = 20, target = null) {
  if (score.wickets >= 10) return { ended: true, reason: 'all_out' };
  if (score.legalBalls >= oversLimit * 6) return { ended: true, reason: 'overs_complete' };
  if (target !== null && score.runs >= target) return { ended: true, reason: 'target_chased' };
  return { ended: false, reason: null };
}

export const DEMO_SQUADS = {
  IND: {
    name: 'India',
    shortName: 'IND',
    flag: '🇮🇳',
    batters: [
      'Rohit Sharma',
      'Yashasvi Jaiswal',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Kuldeep Yadav',
    ],
    bowlers: [
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Hardik Pandya',
      'Kuldeep Yadav',
      'Axar Patel',
    ],
  },
  AUS: {
    name: 'Australia',
    shortName: 'AUS',
    flag: '🇦🇺',
    batters: [
      'Travis Head',
      'David Warner',
      'Mitchell Marsh',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Tim David',
      'Matthew Wade',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
    bowlers: [
      'Mitchell Starc',
      'Josh Hazlewood',
      'Pat Cummins',
      'Adam Zampa',
      'Marcus Stoinis',
    ],
  },
  ENG: {
    name: 'England',
    shortName: 'ENG',
    flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿',
    batters: [
      'Jos Buttler',
      'Phil Salt',
      'Will Jacks',
      'Harry Brook',
      'Liam Livingstone',
      'Moeen Ali',
      'Sam Curran',
      'Chris Jordan',
      'Jofra Archer',
      'Adil Rashid',
      'Reece Topley',
    ],
    bowlers: [
      'Jofra Archer',
      'Adil Rashid',
      'Sam Curran',
      'Chris Jordan',
      'Reece Topley',
    ],
  },
  SA: {
    name: 'South Africa',
    shortName: 'SA',
    flag: '🇿🇦',
    batters: [
      'Quinton de Kock',
      'Reeza Hendricks',
      'Aiden Markram',
      'Heinrich Klaasen',
      'David Miller',
      'Tristan Stubbs',
      'Marco Jansen',
      'Keshav Maharaj',
      'Kagiso Rabada',
      'Anrich Nortje',
      'Tabraiz Shamsi',
    ],
    bowlers: [
      'Kagiso Rabada',
      'Anrich Nortje',
      'Marco Jansen',
      'Keshav Maharaj',
      'Tabraiz Shamsi',
    ],
  },
};

export function pickRandomDeliveryOutcome(randomFn = Math.random) {
  const r = randomFn();
  if (r < 0.05) {
    return { runsOffBat: 0, extras: { type: 'wide', runs: 1 }, isWicket: false, wicketKind: null };
  }
  if (r < 0.08) {
    const batRun = randomFn() < 0.3 ? 1 : 0;
    return {
      runsOffBat: batRun,
      extras: { type: 'noball', runs: 1 },
      isWicket: false,
      wicketKind: null,
    };
  }
  if (r < 0.1) {
    return { runsOffBat: 0, extras: { type: 'legbye', runs: 1 }, isWicket: false, wicketKind: null };
  }
  if (r < 0.15) {
    const kinds = ['caught', 'bowled', 'lbw', 'runout', 'stumped'];
    const wicketKind = kinds[Math.floor(randomFn() * kinds.length)];
    return { runsOffBat: 0, extras: { type: 'none', runs: 0 }, isWicket: true, wicketKind };
  }
  if (r < 0.35) {
    return { runsOffBat: 0, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null };
  }
  if (r < 0.65) {
    return { runsOffBat: 1, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null };
  }
  if (r < 0.77) {
    return { runsOffBat: 2, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null };
  }
  if (r < 0.9) {
    return { runsOffBat: 4, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null };
  }
  return { runsOffBat: 6, extras: { type: 'none', runs: 0 }, isWicket: false, wicketKind: null };
}
