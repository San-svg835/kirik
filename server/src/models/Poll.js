import mongoose from 'mongoose';

const pollOptionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    votes: { type: Number, default: 0 },
  },
  { _id: false }
);

const pollSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    question: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    options: {
      type: [pollOptionSchema],
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length >= 2 && arr.length <= 6,
        message: 'A poll must have between 2 and 6 options',
      },
    },
    totalVotes: {
      type: Number,
      default: 0,
    },
    closesAt: {
      type: Date,
      required: true,
    },
    closed: {
      type: Boolean,
      default: false,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

pollSchema.methods.isExpired = function isExpired() {
  return this.closed || new Date(this.closesAt).getTime() <= Date.now();
};

pollSchema.methods.toPublicJSON = function toPublicJSON(userVoteOptionId = null) {
  const closed = Boolean(this.closed || new Date(this.closesAt).getTime() <= Date.now());
  return {
    type: 'poll_update',
    id: this._id.toString(),
    matchId: this.matchId,
    question: this.question,
    options: this.options.map((o) => ({
      id: o.id,
      label: o.label,
      votes: o.votes || 0,
    })),
    totalVotes: this.totalVotes || 0,
    closesAt: this.closesAt,
    closed,
    userVoteOptionId,
    createdAt: this.createdAt,
  };
};

export const Poll = mongoose.models.Poll || mongoose.model('Poll', pollSchema);
