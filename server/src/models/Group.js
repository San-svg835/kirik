import mongoose from 'mongoose';

const groupSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
    imageUrl: {
      type: String,
      default: '',
    },
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    adminName: {
      type: String,
      required: true,
    },
    members: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        name: { type: String, required: true },
        joinedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

groupSchema.methods.toPublicJSON = function toPublicJSON(currentUserId = null) {
  const uid = currentUserId ? String(currentUserId) : null;
  const membersList = (this.members || []).map((m) => ({
    userId: String(m.userId),
    name: m.name,
    joinedAt: m.joinedAt,
  }));
  return {
    id: this._id.toString(),
    name: this.name,
    description: this.description || '',
    imageUrl: this.imageUrl || '',
    adminId: String(this.adminId),
    adminName: this.adminName,
    memberCount: membersList.length,
    members: membersList,
    isMember: uid ? membersList.some((m) => m.userId === uid) : false,
    isAdmin: uid ? String(this.adminId) === uid : false,
    createdAt: this.createdAt,
  };
};

export const Group = mongoose.models.Group || mongoose.model('Group', groupSchema);
