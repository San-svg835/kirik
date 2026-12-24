import mongoose from 'mongoose';

const standingRowSchema = new mongoose.Schema(
  {
    rank: { type: Number, required: true },
    teamSlug: { type: String, required: true },
    teamName: { type: String, required: true },
    played: { type: Number, default: 0 },
    won: { type: Number, default: 0 },
    lost: { type: Number, default: 0 },
    nrr: { type: String, default: '+0.00' },
    pts: { type: Number, default: 0 },
  },
  { _id: false }
);

const tournamentSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    season: { type: String, default: '2026' },
    format: { type: String, enum: ['T20', 'ODI', 'Test'], default: 'T20' },
    teams: { type: [String], default: [] },
    qualificationRules: { type: String, default: 'Top 2 teams qualify for the final.' },
    standings: { type: [standingRowSchema], default: [] },
    status: { type: String, enum: ['upcoming', 'live', 'completed'], default: 'live' },
    isSampleData: { type: Boolean, default: false },
  },
  { timestamps: true }
);

tournamentSchema.methods.toPublicJSON = function toPublicJSON() {
  return {
    id: this.slug,
    _id: this._id.toString(),
    slug: this.slug,
    name: this.name,
    season: this.season,
    format: this.format,
    teams: this.teams || [],
    qualificationRules: this.qualificationRules,
    standings: this.standings || [],
    status: this.status,
    isSampleData: Boolean(this.isSampleData),
  };
};

export const Tournament =
  mongoose.models.Tournament || mongoose.model('Tournament', tournamentSchema);
