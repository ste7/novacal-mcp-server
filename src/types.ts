import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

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

export type NovacalUser = {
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
