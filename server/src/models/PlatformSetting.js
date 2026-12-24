import mongoose from 'mongoose';

const platformSettingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'global' },
    platformName: { type: String, default: 'Krikbuzz Live' },
    notificationsEnabled: { type: Boolean, default: true },
    defaultSimulationSpeedMs: { type: Number, default: 2500 },
    aiModerationEnabled: { type: Boolean, default: true },
    blockedWords: {
      type: [String],
      default: ['idiot', 'moron', 'stupid', 'hate', 'kill', 'slur', 'abuse', 'scam'],
    },
  },
  { timestamps: true }
);

export const PlatformSetting =
  mongoose.models.PlatformSetting || mongoose.model('PlatformSetting', platformSettingSchema);
