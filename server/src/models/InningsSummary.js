import mongoose from 'mongoose';

const inningsSummarySchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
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
    battingTeam: {
      type: String,
      required: true,
    },
    bowlingTeam: {
      type: String,
      required: true,
    },
    runs: {
      type: Number,
      required: true,
    },
    wickets: {
      type: Number,
      required: true,
    },
    overs: {
      type: String,
      required: true,
    },
    runRate: {
      type: Number,
      required: true,
    },
    summary: {
      type: String,
      required: true,
    },
    highlights: {
      type: [String],
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length === 3,
        message: 'highlights must contain exactly 3 items',
      },
    },
    source: {
      type: String,
      enum: ['ai', 'template'],
      default: 'template',
    },
  },
  {
    timestamps: true,
  }
);

inningsSummarySchema.index({ matchId: 1, cycleId: 1, innings: 1 }, { unique: true });

inningsSummarySchema.methods.toPublicJSON = function toPublicJSON() {
  return {
    type: 'innings_summary',
    id: this._id.toString(),
    matchId: this.matchId,
    cycleId: this.cycleId,
    innings: this.innings,
    battingTeam: this.battingTeam,
    bowlingTeam: this.bowlingTeam,
    runs: this.runs,
    wickets: this.wickets,
    overs: this.overs,
    runRate: this.runRate,
    summary: this.summary,
    highlights: this.highlights,
    source: this.source,
    createdAt: this.createdAt,
  };
};

export const InningsSummary =
  mongoose.models.InningsSummary || mongoose.model('InningsSummary', inningsSummarySchema);
