import type { Clock } from "@/shared/clock";
import { FeatureLockedError, NotFoundError } from "@/shared/errors";
import { markVerified } from "../domain/capability";
import type { SocialAccount } from "../domain/connection";
import { FEATURE_DEFINITIONS, type Feature } from "../domain/features";
import type { SocialAccountRepository } from "../repositories/social-account.repository";

/**
 * Enforces capability states on the server. Every publish, reply or
 * automation service calls `assertAvailable` before touching Meta.
 */
export class CapabilityService {
  constructor(
    private readonly accounts: SocialAccountRepository,
    private readonly clock: Clock,
  ) {}

  async assertAvailable(workspaceId: string, accountId: string, feature: Feature): Promise<SocialAccount> {
    const account = await this.accounts.findById(workspaceId, accountId);
    if (!account || account.status === "REMOVED") throw new NotFoundError("This account is not connected.");
    if (account.status === "NEEDS_RECONNECT") throw new FeatureLockedError("The Meta connection needs to be reconnected before this account can be used.");
    const def = FEATURE_DEFINITIONS[feature];
    if (def.platform !== account.platform) throw new FeatureLockedError(`${def.label} is not available for ${account.platform === "FACEBOOK" ? "Facebook Pages" : "Instagram accounts"}.`);
    const rec = account.capabilities[feature];
    if (!rec) throw new FeatureLockedError(`${def.label} is not turned on for this connection. Turn it on in Connections and generate a token with its scopes.`);
    if (rec.state !== "AVAILABLE") throw new FeatureLockedError(`${def.label} is locked: ${rec.reason}`);
    return account;
  }

  /**
   * A real event proved the feature works (e.g. a message from a person with
   * no app role arrived). Unlocks UNVERIFIED features; never bypasses missing
   * scopes, tasks or Advanced Access.
   */
  async recordLiveEvent(workspaceId: string, accountId: string, feature: Feature): Promise<boolean> {
    const account = await this.accounts.findById(workspaceId, accountId);
    const rec = account?.capabilities[feature];
    if (!account || !rec || rec.state !== "UNVERIFIED") return false;
    await this.accounts.updateCapabilities(workspaceId, accountId, { ...account.capabilities, [feature]: markVerified(rec, this.clock.now()) });
    return true;
  }

  /**
   * Starts a live test for a feature that needs a real event (Messenger,
   * Instagram messages, Instagram comment webhooks). The person confirms the
   * tester has no role on the app, as Meta's Standard Access requires.
   */
  async startLiveTest(workspaceId: string, accountId: string, feature: Feature): Promise<SocialAccount> {
    const account = await this.accounts.findById(workspaceId, accountId);
    if (!account) throw new NotFoundError("This account is not connected.");
    const rec = account.capabilities[feature];
    if (!rec || rec.state !== "UNVERIFIED") throw new FeatureLockedError(rec ? `${FEATURE_DEFINITIONS[feature].label} cannot be tested now: ${rec.reason}` : "This feature is not turned on.");
    await this.accounts.updateCapabilities(workspaceId, accountId, { ...account.capabilities, [feature]: { ...rec, liveTestStartedAt: this.clock.now() } });
    return (await this.accounts.findById(workspaceId, accountId))!;
  }

  /** A real inbound event arrived: completes a running live test for that feature. */
  async completeLiveTest(workspaceId: string, accountId: string, feature: Feature, eventAt: Date): Promise<boolean> {
    const account = await this.accounts.findById(workspaceId, accountId);
    const rec = account?.capabilities[feature];
    if (!account || !rec || rec.state !== "UNVERIFIED" || !rec.liveTestStartedAt || eventAt < rec.liveTestStartedAt) return false;
    await this.accounts.updateCapabilities(workspaceId, accountId, { ...account.capabilities, [feature]: markVerified(rec, this.clock.now()) });
    return true;
  }
}
