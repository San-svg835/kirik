import mongoose from 'mongoose';

const extrasSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['none', 'wide', 'noball', 'bye', 'legbye'],
      default: 'none',
    },
    runs: { type: Number, default: 0 },
  },
  { _id: false }
);

const wicketSchema = new mongoose.Schema(
  {
    kind: {
      type: String,
      enum: ['bowled', 'caught', 'lbw', 'runout', 'stumped'],
      required: true,
    },
    batterOut: { type: String, required: true },
    fielder: { type: String, default: null },
  },
  { _id: false }
);

const ballSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      index: true,
    },
    cycleId: {
      type: Number,
      required: true,
    },
    seq: {
      type: Number,
      required: true,
    },
    innings: {
      type: Number,
      enum: [1, 2],
      required: true,
    },
    over: {
      type: Number,
      required: true,
    },
    ballInOver: {
      type: Number,
      required: true,
    },
    isLegal: {
      type: Boolean,
      required: true,
    },
    batter: {
      type: String,
      required: true,
    },
    batterRuns: {
      type: Number,
      default: 0,
    },
    batterMilestones: {
      type: [Number],
      default: [],
    },
    bowler: {
      type: String,
      required: true,
    },
    runs: {
      type: Number,
      required: true,
      default: 0,
    },
    runsOffBat: {
      type: Number,
      required: true,
      default: 0,
    },
    extras: {
      type: extrasSchema,
      default: () => ({ type: 'none', runs: 0 }),
    },
    isWicket: {
      type: Boolean,
      default: false,
    },
    wicket: {
      type: wicketSchema,
      default: null,
    },
    commentary: {
      type: String,
      default: '',
    },
    matchStateAfter: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    postProcessingPending: {
      type: Boolean,
      default: false,
      index: true,
    },
    overCompleted: {
      type: Boolean,
      default: false,
    },
    inningsEnded: {
      type: Boolean,
      default: false,
    },
    location: {
      x: { type: Number, default: null },
      y: { type: Number, default: null },
      pitchX: { type: Number, default: null },
      pitchY: { type: Number, default: null },
    },
    scoreboard: {
      runs: { type: Number, required: true },
      wickets: { type: Number, required: true },
      legalBalls: { type: Number, required: true },
      overs: { type: String, required: true },
      runRate: { type: Number, required: true },
    },
  },
  {
    timestamps: true,
  }
);

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, cycleId: 1, innings: 1, over: 1 });

export const Ball = mongoose.models.Ball || mongoose.model('Ball', ballSchema);
