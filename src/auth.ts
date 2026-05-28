import type {
  Env,
  NovaCalUser,
  OAuthRequest,
  OAuthSessionProps,
  StoredCredential,
} from "./types";

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function jsonText(data: unknown) {
  return JSON.stringify(data, null, 2);
}

function buildHeaders(apiKey: string) {
  return {
    Authorization: `Bearer ${apiKey}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

async function novacalFetch(
  env: Pick<Env, "NOVACAL_API_BASE_URL">,
  apiKey: string,
  path: string,
  init?: RequestInit,
) {
  const response = await fetch(`${env.NOVACAL_API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...buildHeaders(apiKey),
      ...(init?.headers ?? {}),
    },
  });

  if (response.status === 204) {
    return { status: response.status, data: null };
  }

  const text = await response.text();
  const data = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new Error(
      `NovaCal API request failed (${response.status}): ${jsonText(data)}`,
    );
  }

  return { status: response.status, data };
}

function getUserName(user: NovaCalUser) {
  const fullName = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
  return fullName || user.name?.trim() || user.email?.trim() || `NovaCal user ${user.id}`;
}

export async function fetchNovaCalUser(env: Env, apiKey: string) {
  const result = await novacalFetch(env, apiKey, "/v1/users/me");
  const data = result.data as { success?: boolean; data?: NovaCalUser } | null;
  if (!data?.data?.id) {
    throw new Error("NovaCal API returned an unexpected user payload.");
  }
  return data.data;
}

export async function upsertCredential(env: Env, apiKey: string, user: NovaCalUser) {
  const userId = `novacal_${user.id}`;
  const fullName = getUserName(user);

  await env.DB.prepare(
    `INSERT INTO user_credentials (
      user_id,
      novacal_user_id,
      email,
      full_name,
      api_key,
      updated_at
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(novacal_user_id) DO UPDATE SET
      user_id = excluded.user_id,
      novacal_user_id = excluded.novacal_user_id,
      email = excluded.email,
      full_name = excluded.full_name,
      api_key = excluded.api_key,
      updated_at = excluded.updated_at`,
  )
    .bind(
      userId,
      user.id,
      user.email ?? null,
      fullName,
      apiKey,
      new Date().toISOString(),
    )
    .run();

  return {
    userId,
    props: {
      userId,
      novacalUserId: user.id,
      email: user.email ?? null,
      name: fullName,
    } satisfies OAuthSessionProps,
  };
}

export async function getCredential(env: Env, userId: string) {
  const row = await env.DB.prepare(
    `SELECT user_id, novacal_user_id, email, full_name, api_key
     FROM user_credentials
     WHERE user_id = ?`,
  )
    .bind(userId)
    .first<StoredCredential>();

  return row ?? null;
}

export function renderAuthorizePage(options: {
  clientName: string;
  requestedScopes: string[];
  oauthRequest: OAuthRequest;
  error?: string;
  apiKey?: string;
}) {
  const scopeLabel =
    options.requestedScopes.length > 0
      ? options.requestedScopes.join(", ")
      : "novacal";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Connect NovaCal</title>
    <style>
      :root {
        color-scheme: light dark;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: #f6f7fb;
        color: #111827;
      }
      main {
        width: min(100%, 480px);
        padding: 32px 20px;
      }
      .panel {
        background: #ffffff;
        border: 1px solid #e5e7eb;
        border-radius: 8px;
        padding: 24px;
        box-shadow: 0 12px 30px rgba(17, 24, 39, 0.08);
      }
      h1 {
        margin: 0 0 12px;
        font-size: 28px;
        line-height: 1.15;
      }
      p {
        margin: 0 0 16px;
        line-height: 1.5;
      }
      .meta {
        color: #4b5563;
        font-size: 14px;
      }
      .error {
        margin: 0 0 16px;
        padding: 12px 14px;
        border-radius: 6px;
        background: #fef2f2;
        color: #991b1b;
        border: 1px solid #fecaca;
      }
      label {
        display: block;
        margin: 0 0 8px;
        font-weight: 600;
      }
      input {
        width: 100%;
        box-sizing: border-box;
        border: 1px solid #d1d5db;
        border-radius: 6px;
        padding: 12px 14px;
        font: inherit;
        margin-bottom: 16px;
      }
      button {
        width: 100%;
        border: 0;
        border-radius: 6px;
        background: #111827;
        color: #ffffff;
        padding: 12px 16px;
        font: inherit;
        font-weight: 600;
        cursor: pointer;
      }
      small {
        display: block;
        margin-top: 12px;
        color: #6b7280;
        line-height: 1.5;
      }
    </style>
  </head>
  <body>
    <main>
      <section class="panel">
        <h1>Connect NovaCal</h1>
        <p>${escapeHtml(options.clientName)} wants to use your NovaCal MCP tools.</p>
        <p class="meta">Requested scope: ${escapeHtml(scopeLabel)}</p>
        ${
          options.error
            ? `<div class="error">${escapeHtml(options.error)}</div>`
            : ""
        }
        <form method="post">
          <input type="hidden" name="response_type" value="${escapeHtml(options.oauthRequest.responseType)}" />
          <input type="hidden" name="client_id" value="${escapeHtml(options.oauthRequest.clientId)}" />
          <input type="hidden" name="redirect_uri" value="${escapeHtml(options.oauthRequest.redirectUri)}" />
          <input type="hidden" name="scope" value="${escapeHtml(options.oauthRequest.scope.join(" "))}" />
          <input type="hidden" name="state" value="${escapeHtml(options.oauthRequest.state)}" />
          <input type="hidden" name="code_challenge" value="${escapeHtml(options.oauthRequest.codeChallenge ?? "")}" />
          <input type="hidden" name="code_challenge_method" value="${escapeHtml(options.oauthRequest.codeChallengeMethod ?? "")}" />
          <label for="api_key">NovaCal API key</label>
          <input
            id="api_key"
            name="api_key"
            type="password"
            autocomplete="off"
            spellcheck="false"
            value="${escapeHtml(options.apiKey ?? "")}"
            required
          />
          <button type="submit">Connect</button>
        </form>
        <small>
          MVP note: this stores your NovaCal API key in this Worker's database so MCP tools can call the NovaCal API on your behalf.
        </small>
      </section>
    </main>
  </body>
</html>`;
}
