import mongoose from 'mongoose';

export const VALID_BUCKETS = ['0-5', '6-10', '11+'];

const predictionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    userName: {
      type: String,
      required: true,
    },
    matchId: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    cycleId: {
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
      min: 0,
    },
    bucket: {
      type: String,
      enum: VALID_BUCKETS,
      required: true,
    },
    actualRuns: {
      type: Number,
      default: null,
    },
    points: {
      type: Number,
      enum: [0, 3, 10, null],
      default: null,
    },
    status: {
      type: String,
      enum: ['pending', 'scored'],
      default: 'pending',
    },
    scoredAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Enforces ONE prediction per fan, match, cycle, innings, and over at the database level
predictionSchema.index(
  { userId: 1, matchId: 1, cycleId: 1, innings: 1, over: 1 },
  { unique: true }
);
predictionSchema.index({ matchId: 1, status: 1, points: -1 });
predictionSchema.index({ matchId: 1, cycleId: 1, innings: 1, over: 1 });

export const Prediction = mongoose.models.Prediction || mongoose.model('Prediction', predictionSchema);
