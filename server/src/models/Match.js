import mongoose from 'mongoose';

const inningsScoreSchema = new mongoose.Schema(
  {
    innings: { type: Number, required: true, enum: [1, 2] },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    runs: { type: Number, default: 0 },
    wickets: { type: Number, default: 0 },
    legalBalls: { type: Number, default: 0 },
    overs: { type: String, default: '0.0' },
    runRate: { type: Number, default: 0 },
    extras: {
      wides: { type: Number, default: 0 },
      noBalls: { type: Number, default: 0 },
      byes: { type: Number, default: 0 },
      legByes: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
    },
  },
  { _id: false }
);

const teamInfoSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    shortName: { type: String, required: true },
    flag: { type: String, default: '' },
    playingXI: {
      type: [{ type: String, trim: true }],
      default: [],
      validate: {
        validator: (players) =>
          players.length === 0 ||
          (players.length === 11 &&
            new Set(players.map((player) => player.toLowerCase())).size === 11),
        message: 'A playing XI must contain exactly 11 unique players',
      },
    },
    substitutes: { type: [{ type: String, trim: true }], default: [] },
  },
  { _id: false }
);

const batterScoreSchema = new mongoose.Schema(
  {
    batter: { type: String, required: true },
    runs: { type: Number, default: 0 },
  },
  { _id: false }
);

const playerOfTheMatchSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: '' },
    team: { type: String, trim: true, default: '' },
    contribution: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const currentPlayersSchema = new mongoose.Schema(
  {
    striker: { type: String, default: '' },
    nonStriker: { type: String, default: '' },
    bowler: { type: String, default: '' },
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    title: { type: String, required: true },
    teamA: { type: teamInfoSchema, required: true },
    teamB: { type: teamInfoSchema, required: true },
    format: { type: String, enum: ['T20', 'ODI', 'Test'], default: 'T20' },
    oversLimit: { type: Number, default: 20 },
    gender: { type: String, enum: ['men', 'women'], default: 'men' },
    level: { type: String, enum: ['international', 'league', 'domestic'], default: 'international' },
    competition: { type: String, default: 'Krikbuzz Demo Series' },
    season: { type: String, default: '2026' },
    venue: { type: String, default: 'Krikbuzz Stadium (Demo)' },
    status: { type: String, enum: ['upcoming', 'live', 'completed'], default: 'live' },
    isDemo: { type: Boolean, default: false },
    isSampleData: { type: Boolean, default: true },
    // Persistent simulator state
    cycleId: { type: Number, default: 1 },
    currentSeq: { type: Number, default: 0 },
    innings: { type: Number, enum: [1, 2], default: 1 },
    phase: {
      type: String,
      enum: ['playing', 'innings_break', 'completed'],
      default: 'playing',
    },
    target: { type: Number, default: null },
    statusText: { type: String, default: 'Match in progress' },
    playerOfTheMatch: { type: playerOfTheMatchSchema, default: null },
    simulatorEnabled: { type: Boolean, default: true },
    simulationSpeedMs: { type: Number, default: 2500 },
    lastBallAt: { type: Date, default: null },
    scores: { type: [inningsScoreSchema], default: [] },
    // Current striker / non-striker / bowler indices for resume consistency
    batterIndex: { type: Number, default: 0 },
    nonStrikerIndex: { type: Number, default: 1 },
    nextBatterIndex: { type: Number, default: 2 },
    bowlerIndex: { type: Number, default: 0 },
    currentPlayers: { type: currentPlayersSchema, default: () => ({}) },
    batterScoreCycleId: { type: Number, default: 0 },
    batterScoreInnings: { type: Number, default: 0 },
    batterScores: { type: [batterScoreSchema], default: [] },
  },
  {
    timestamps: true,
  }
);

matchSchema.methods.toPublicJSON = function toPublicJSON() {
  return {
    id: this.matchId,
    matchId: this.matchId,
    title: this.title,
    teamA: this.teamA,
    teamB: this.teamB,
    format: this.format,
    oversLimit: this.oversLimit,
    gender: this.gender,
    level: this.level,
    competition: this.competition,
    season: this.season,
    venue: this.venue,
    status: this.status,
    isDemo: this.isDemo,
    isSampleData: this.isSampleData,
    cycleId: this.cycleId,
    currentSeq: this.currentSeq,
    innings: this.innings,
    phase: this.phase,
    target: this.target,
    statusText: this.statusText,
    playerOfTheMatch: this.playerOfTheMatch || null,
    simulatorEnabled: this.simulatorEnabled,
    simulationSpeedMs: this.simulationSpeedMs || 2500,
    lastBallAt: this.lastBallAt,
    scores: this.scores,
    currentPlayers: this.currentPlayers || { striker: '', nonStriker: '', bowler: '' },
  };
};

export const Match = mongoose.models.Match || mongoose.model('Match', matchSchema);
