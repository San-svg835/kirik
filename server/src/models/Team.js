import mongoose from 'mongoose';

const teamSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    shortName: { type: String, required: true, uppercase: true, trim: true },
    logoUrl: { type: String, default: '' },
    gender: { type: String, enum: ['men', 'women'], default: 'men' },
    level: { type: String, enum: ['international', 'league', 'domestic'], default: 'international' },
    description: { type: String, default: '' },
    stats: {
      matches: { type: Number, default: 0 },
      wins: { type: Number, default: 0 },
      losses: { type: Number, default: 0 },
    },
    followerCount: { type: Number, default: 0 },
    isSampleData: { type: Boolean, default: false },
  },
  { timestamps: true }
);

teamSchema.methods.toPublicJSON = function toPublicJSON(isFollowing = false) {
  return {
    id: this.slug,
    _id: this._id.toString(),
    slug: this.slug,
    name: this.name,
    shortName: this.shortName,
    logoUrl: this.logoUrl || '',
    gender: this.gender,
    level: this.level,
    description: this.description || '',
    stats: this.stats || { matches: 0, wins: 0, losses: 0 },
    followerCount: this.followerCount || 0,
    isFollowing,
    isSampleData: Boolean(this.isSampleData),
  };
};

export const Team = mongoose.models.Team || mongoose.model('Team', teamSchema);
