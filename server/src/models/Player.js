import mongoose from 'mongoose';

const playerSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    teamSlug: { type: String, required: true, lowercase: true, trim: true, index: true },
    role: { type: String, enum: ['batter', 'bowler', 'allrounder', 'wicketkeeper'], default: 'batter' },
    imageUrl: { type: String, default: '' },
    bio: { type: String, default: '' },
    stats: {
      matches: { type: Number, default: 0 },
      runs: { type: Number, default: 0 },
      average: { type: Number, default: 0 },
      strikeRate: { type: Number, default: 0 },
      wickets: { type: Number, default: 0 },
      economy: { type: Number, default: 0 },
    },
    followerCount: { type: Number, default: 0 },
    isSampleData: { type: Boolean, default: false },
  },
  { timestamps: true }
);

playerSchema.methods.toPublicJSON = function toPublicJSON(isFollowing = false) {
  return {
    id: this.slug,
    _id: this._id.toString(),
    slug: this.slug,
    name: this.name,
    teamId: this.teamSlug,
    teamSlug: this.teamSlug,
    role: this.role,
    imageUrl: this.imageUrl || '',
    bio: this.bio || '',
    stats: this.stats || { matches: 0, runs: 0, average: 0, strikeRate: 0, wickets: 0, economy: 0 },
    followerCount: this.followerCount || 0,
    isFollowing,
    isSampleData: Boolean(this.isSampleData),
  };
};

export const Player = mongoose.models.Player || mongoose.model('Player', playerSchema);
