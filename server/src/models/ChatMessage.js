import mongoose from 'mongoose';

const reactionSchema = new mongoose.Schema(
  {
    emoji: { type: String, required: true },
    userIds: { type: [String], default: [] },
  },
  { _id: false }
);

const chatMessageSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    userName: {
      type: String,
      required: true,
      trim: true,
    },
    avatarUrl: {
      type: String,
      default: '',
    },
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    replyTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ChatMessage',
      default: null,
    },
    reactions: {
      type: [reactionSchema],
      default: [],
    },
    isPinned: {
      type: Boolean,
      default: false,
    },
    isAnnouncement: {
      type: Boolean,
      default: false,
    },
    moderation: {
      method: { type: String, enum: ['ai', 'filter'], default: 'filter' },
      flagged: { type: Boolean, default: false },
    },
  },
  {
    timestamps: true,
  }
);

chatMessageSchema.index({ matchId: 1, createdAt: -1 });
chatMessageSchema.index({ matchId: 1, isPinned: 1 });

chatMessageSchema.methods.toPublicJSON = function toPublicJSON() {
  return {
    type: 'chat',
    id: this._id.toString(),
    matchId: this.matchId,
    userId: String(this.userId),
    userName: this.userName,
    avatarUrl: this.avatarUrl || '',
    text: this.text,
    replyTo: this.replyTo ? String(this.replyTo) : null,
    reactions: this.reactions || [],
    isPinned: Boolean(this.isPinned),
    isAnnouncement: Boolean(this.isAnnouncement),
    moderationMethod: this.moderation?.method || 'filter',
    createdAt: this.createdAt,
  };
};

export const ChatMessage =
  mongoose.models.ChatMessage || mongoose.model('ChatMessage', chatMessageSchema);
