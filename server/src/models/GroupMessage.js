import mongoose from 'mongoose';

const groupMessageSchema = new mongoose.Schema(
  {
    groupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Group',
      required: true,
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
    },
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
  },
  { timestamps: true }
);

groupMessageSchema.index({ groupId: 1, createdAt: -1 });

groupMessageSchema.methods.toPublicJSON = function toPublicJSON() {
  return {
    id: this._id.toString(),
    groupId: String(this.groupId),
    userId: String(this.userId),
    userName: this.userName,
    text: this.text,
    createdAt: this.createdAt,
  };
};

export const GroupMessage =
  mongoose.models.GroupMessage || mongoose.model('GroupMessage', groupMessageSchema);
