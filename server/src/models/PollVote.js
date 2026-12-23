import mongoose from 'mongoose';

const pollVoteSchema = new mongoose.Schema(
  {
    pollId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Poll',
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    optionId: {
      type: String,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

// Enforces ONE vote per fan per poll at the database level
pollVoteSchema.index({ pollId: 1, userId: 1 }, { unique: true });

export const PollVote =
  mongoose.models.PollVote || mongoose.model('PollVote', pollVoteSchema);
