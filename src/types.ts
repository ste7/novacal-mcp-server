import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

/**
 * Encrypted by OAuthProvider and only recoverable with the user's access token,
 * so the Novacal API key is never stored in readable form.
 */
export type OAuthSessionProps = {
  userId: string;
  novacalUserId: number;
  email: string | null;
  name: string;
  timezone: string | null;
  apiKey: string;
};

export type Env = {
  NOVACAL_API_BASE_URL: string;
  OAUTH_KV: KVNamespace;
  DB: D1Database;
  OAUTH_PROVIDER: OAuthHelpers;
};

export type NovacalUser = {
  id: number;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  name?: string | null;
  timezone?: string | null;
};
