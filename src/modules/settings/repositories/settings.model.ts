import mongoose, { Schema, type Model } from "mongoose";

/** Global key/value settings documents (e.g. _id "ai"). */
export interface SettingsDoc {
  _id: string;
  value: Record<string, unknown>;
  updatedBy: string | null;
  updatedAt: Date;
}

const settingsSchema = new Schema<SettingsDoc>(
  {
    _id: { type: String, required: true },
    value: { type: Schema.Types.Mixed, required: true, default: () => ({}) },
    updatedBy: { type: String, default: null },
  },
  { collection: "settings", timestamps: { createdAt: false, updatedAt: true }, versionKey: false, minimize: false },
);

export const SettingsModel: Model<SettingsDoc> =
  (mongoose.models.Settings as Model<SettingsDoc> | undefined) ?? mongoose.model<SettingsDoc>("Settings", settingsSchema);
