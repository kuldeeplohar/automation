export interface BrandProfile {
  businessName?: string;
  industry?: string;
  products?: string;
  audience?: string;
  tone?: string;
  language?: "hindi" | "hinglish" | "english";
  colours?: string[];
  logoMediaId?: string | null;
  bannedWords?: string[];
  requiredDisclaimers?: string[];
}

export interface Workspace {
  id: string;
  ownerId: string;
  name: string;
  planId: string;
  timezone: string;
  brandProfile: BrandProfile;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewWorkspace {
  ownerId: string;
  name: string;
  planId: string;
  timezone?: string;
}

export const DEFAULT_TIMEZONE = "Asia/Kolkata";
