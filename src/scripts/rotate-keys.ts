import { connectDb, disconnectDb } from "@/shared/db/connection";
import { getSecretBox } from "@/shared/crypto/encryption";
import { aad } from "@/modules/connections/services/connection.service";
import { MetaConnectionModel } from "@/modules/connections/repositories/meta-connection.model";
import { SocialAccountModel } from "@/modules/connections/repositories/social-account.model";
import { SettingsModel } from "@/modules/settings/repositories/settings.model";

/**
 * Re-encrypts every stored secret with the active key version
 * (ENCRYPTION_ACTIVE_KEY_VERSION, or the highest in ENCRYPTION_KEYS).
 * Safe to run more than once; values already on the active key are skipped.
 *
 *   npm run keys:rotate
 */
async function main() {
  await connectDb();
  const box = getSecretBox();
  const re = (value: string | null | undefined, context: string): string | null => {
    if (!value || !value.startsWith("enc:") || !box.needsReEncryption(value)) return null;
    return box.encrypt(box.decrypt(value, context), context);
  };
  let changed = 0;

  for await (const c of MetaConnectionModel.find({}, { appSecretEnc: 1, tokenEnc: 1, verifyTokenEnc: 1, webhookKey: 1 }).cursor()) {
    const id = c._id.toHexString();
    const set: Record<string, string> = {};
    const a = re(c.appSecretEnc, aad.appSecret(id));
    const t = re(c.tokenEnc, aad.token(id));
    const v = re(c.verifyTokenEnc, aad.verifyToken(c.webhookKey));
    if (a) set.appSecretEnc = a;
    if (t) set.tokenEnc = t;
    if (v) set.verifyTokenEnc = v;
    if (Object.keys(set).length) {
      await MetaConnectionModel.updateOne({ _id: c._id }, { $set: set });
      changed += Object.keys(set).length;
    }
  }

  for await (const s of SocialAccountModel.find({ pageTokenEnc: { $ne: null } }, { pageTokenEnc: 1, workspaceId: 1, platform: 1, externalId: 1 }).cursor()) {
    const next = re(s.pageTokenEnc, aad.pageToken(s.workspaceId.toHexString(), s.platform, s.externalId));
    if (next) {
      await SocialAccountModel.updateOne({ _id: s._id }, { $set: { pageTokenEnc: next } });
      changed += 1;
    }
  }

  const ai = await SettingsModel.findById("ai").lean();
  const keyEnc = typeof ai?.value?.keyEnc === "string" ? ai.value.keyEnc : null;
  const nextKey = re(keyEnc, "settings:ai:openaiKey");
  if (nextKey && ai) {
    await SettingsModel.updateOne({ _id: "ai" }, { $set: { "value.keyEnc": nextKey } });
    changed += 1;
  }

  console.log(`Re-encrypted ${changed} value(s) with the active key.`);
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
