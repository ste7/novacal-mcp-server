export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type OAuthRequest = {
  responseType: string;
  clientId: string;
  redirectUri: string;
  scope: string[];
  state: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
};

export type OAuthClient = {
  clientId: string;
  clientName?: string;
};

export type OAuthHelpers = {
  parseAuthRequest(request: Request): Promise<OAuthRequest>;
  lookupClient(clientId: string): Promise<OAuthClient | null>;
  completeAuthorization(options: {
    request: OAuthRequest;
    userId: string;
    metadata: JsonValue;
    scope: string[];
    props: JsonValue;
  }): Promise<{ redirectTo: string }>;
};

export type OAuthSessionProps = {
  userId: string;
  novacalUserId: number;
  email: string | null;
  name: string;
  timezone: string | null;
};

export type Env = {
  NOVACAL_API_BASE_URL: string;
  OAUTH_KV: KVNamespace;
  DB: D1Database;
  OAUTH_PROVIDER: OAuthHelpers;
};

export type NovaCalUser = {
  id: number;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  name?: string | null;
  timezone?: string | null;
};

export type StoredCredential = {
  user_id: string;
  novacal_user_id: number;
  email: string | null;
  full_name: string | null;
  api_key: string;
};
