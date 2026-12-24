import mongoose from 'mongoose';

const followSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    targetType: { type: String, enum: ['team', 'player'], required: true },
    targetId: { type: String, required: true, lowercase: true, trim: true },
  },
  { timestamps: true }
);

followSchema.index({ userId: 1, targetType: 1, targetId: 1 }, { unique: true });

export const Follow = mongoose.models.Follow || mongoose.model('Follow', followSchema);
