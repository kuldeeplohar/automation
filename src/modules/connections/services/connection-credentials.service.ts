import type { ConnectorCredentials } from "@/integrations/meta/connector";
import type { SecretBox } from "@/shared/crypto/encryption";
import { FeatureLockedError, NotFoundError } from "@/shared/errors";
import type { MetaConnection, SocialAccount } from "../domain/connection";
import type { MetaConnectionRepository } from "../repositories/meta-connection.repository";
import type { SocialAccountRepository } from "../repositories/social-account.repository";
import { aad } from "./connection.service";

export interface AccountCredentials {
  connection: MetaConnection;
  account: SocialAccount;
  creds: ConnectorCredentials;
  pageToken: string;
}

/**
 * Decrypts what a Meta call for one account needs. Only server code (the
 * worker and services) uses this; results never leave the process.
 */
export class ConnectionCredentialService {
  constructor(
    private readonly connections: MetaConnectionRepository,
    private readonly accounts: SocialAccountRepository,
    private readonly secrets: SecretBox,
  ) {}

  async forAccount(workspaceId: string, accountId: string): Promise<AccountCredentials> {
    const account = await this.accounts.findById(workspaceId, accountId);
    if (!account || account.status === "REMOVED") throw new NotFoundError("This account is no longer connected.");
    const connection = await this.connections.findById(workspaceId, account.connectionId);
    if (!connection || connection.status === "DISCONNECTED") throw new NotFoundError("The Meta connection was removed.");
    if (connection.status === "NEEDS_RECONNECT") throw new FeatureLockedError("The Meta connection needs to be reconnected.");
    const s = await this.connections.getSecrets(workspaceId, connection.id);
    const pageTokenEnc = await this.accounts.getPageTokenEnc(workspaceId, accountId);
    if (!s?.appId || !s.appSecretEnc || !s.tokenEnc || !pageTokenEnc) throw new FeatureLockedError("The Meta connection is incomplete. Finish the setup again.");
    return {
      connection,
      account,
      creds: {
        appId: s.appId,
        appSecret: this.secrets.decrypt(s.appSecretEnc, aad.appSecret(connection.id)),
        accessToken: this.secrets.decrypt(s.tokenEnc, aad.token(connection.id)),
      },
      pageToken: this.secrets.decrypt(pageTokenEnc, aad.pageToken(workspaceId, account.platform, account.externalId)),
    };
  }
}
