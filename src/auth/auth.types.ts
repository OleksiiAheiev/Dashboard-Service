export const AUTH_PROVIDERS = ['google', 'telegram'] as const;
export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

export type AuthIntent = 'login' | 'register' | 'link';

export type ProviderIdentity = {
  provider: AuthProvider;
  subject: string;
  email?: string;
  emailVerified: boolean;
  displayName: string;
  avatarUrl?: string;
};

export type AuthenticatedUser = {
  id: string;
  displayName: string;
  email: string | null;
  emailVerified: boolean;
  workspaceId: string;
  workspaceRole: string;
  sessionId: string;
};
