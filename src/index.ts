import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { WorkerEntrypoint } from "cloudflare:workers";
import { z } from "zod";

type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

type OAuthRequest = {
  responseType: string;
  clientId: string;
  redirectUri: string;
  scope: string[];
  state: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
};

type OAuthClient = {
  clientId: string;
  clientName?: string;
};

type OAuthHelpers = {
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

type OAuthSessionProps = {
  userId: string;
  novacalUserId: number;
  email: string | null;
  name: string;
};

type Env = {
  NOVACAL_API_BASE_URL: string;
  OAUTH_KV: KVNamespace;
  DB: D1Database;
  OAUTH_PROVIDER: OAuthHelpers;
};

type NovaCalUser = {
  id: number;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  name?: string | null;
};

type StoredCredential = {
  user_id: string;
  novacal_user_id: number;
  email: string | null;
  full_name: string | null;
  api_key: string;
};

function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data, null, 2), {
    ...init,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...(init?.headers ?? {}),
    },
  });
}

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
  const data = text ? (JSON.parse(text) as JsonValue) : null;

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

async function fetchNovaCalUser(env: Env, apiKey: string) {
  const result = await novacalFetch(env, apiKey, "/v1/users/me");
  const data = result.data as { success?: boolean; data?: NovaCalUser } | null;
  if (!data?.data?.id) {
    throw new Error("NovaCal API returned an unexpected user payload.");
  }
  return data.data;
}

async function upsertCredential(env: Env, apiKey: string, user: NovaCalUser) {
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

async function getCredential(env: Env, userId: string) {
  const row = await env.DB.prepare(
    `SELECT user_id, novacal_user_id, email, full_name, api_key
     FROM user_credentials
     WHERE user_id = ?`,
  )
    .bind(userId)
    .first<StoredCredential>();

  return row ?? null;
}

function renderAuthorizePage(options: {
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

function createServer(env: Env, apiKey: string, session: OAuthSessionProps) {
  const server = new McpServer(
    {
      name: "novacal-mcp",
      version: "0.2.0",
    },
    {
      instructions:
        `Use these tools to inspect event types, availability, and events in NovaCal. The authenticated NovaCal account is ${session.name}${session.email ? ` (${session.email})` : ""}.`,
    },
  );

  server.registerTool(
    "list_event_types",
    {
      title: "List Event Types",
      description: "List all event types available to the authenticated NovaCal account.",
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async () => {
      const result = await novacalFetch(env, apiKey, "/v1/event-types");
      return {
        content: [{ type: "text", text: jsonText(result.data) }],
        structuredContent: { result: result.data },
      };
    },
  );

  server.registerTool(
    "get_event_type",
    {
      title: "Get Event Type",
      description: "Fetch a single event type by numeric ID.",
      inputSchema: z.object({
        id: z.number().int().positive(),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async ({ id }) => {
      const result = await novacalFetch(env, apiKey, `/v1/event-types/${id}`);
      return {
        content: [{ type: "text", text: jsonText(result.data) }],
        structuredContent: { result: result.data },
      };
    },
  );

  server.registerTool(
    "create_event_type",
    {
      title: "Create Event Type",
      description: "Create a NovaCal event type.",
      inputSchema: z.object({
        name: z.string().min(1).max(55),
        slug: z.string().min(1).max(80),
        type: z.enum(["one_on_one", "group", "round_robin", "collective"]),
        duration: z.number().int().min(1).max(1440),
        hidden_from_profile: z.boolean(),
        color: z.string().regex(/^#([A-Fa-f0-9]{6})$/),
        description: z.string().max(5000).optional(),
        max_group_size: z.number().int().min(2).max(10).optional(),
        redirect_enabled: z.boolean().optional(),
        redirect_url: z.string().url().optional(),
        time_slot_interval: z.number().int().min(5).max(120).optional(),
        buffer_time_before_event: z.number().int().min(0).max(120).optional(),
        buffer_time_after_event: z.number().int().min(0).max(120).optional(),
        min_scheduling_notice: z.number().int().min(0).max(43200).optional(),
        min_scheduling_notice_type: z.enum(["minutes", "hours", "days"]).optional(),
        team_id: z.number().int().positive().optional(),
      }),
    },
    async (input) => {
      const result = await novacalFetch(env, apiKey, "/v1/event-types", {
        method: "POST",
        body: JSON.stringify(input),
      });
      return {
        content: [{ type: "text", text: jsonText(result.data) }],
        structuredContent: { result: result.data },
      };
    },
  );

  server.registerTool(
    "get_availability",
    {
      title: "Get Availability",
      description: "Get availability ranges for an event type between two dates.",
      inputSchema: z.object({
        event_type_id: z.number().int().positive(),
        start: z.string().date(),
        end: z.string().date(),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async ({ event_type_id, start, end }) => {
      const query = new URLSearchParams({
        event_type_id: String(event_type_id),
        start,
        end,
      });
      const result = await novacalFetch(
        env,
        apiKey,
        `/v1/availability?${query.toString()}`,
      );
      return {
        content: [{ type: "text", text: jsonText(result.data) }],
        structuredContent: { result: result.data },
      };
    },
  );

  server.registerTool(
    "list_events",
    {
      title: "List Events",
      description: "List events available to the authenticated NovaCal account.",
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async () => {
      const result = await novacalFetch(env, apiKey, "/v1/events");
      return {
        content: [{ type: "text", text: jsonText(result.data) }],
        structuredContent: { result: result.data },
      };
    },
  );

  server.registerTool(
    "create_event",
    {
      title: "Create Event",
      description: "Book a new event using the NovaCal public API.",
      inputSchema: z.object({
        event_type_id: z.number().int().positive(),
        start: z.string().datetime(),
        end: z.string().datetime(),
        timezone: z.string().min(1),
        time_format: z.union([z.literal(12), z.literal(24)]),
        location: z
          .object({
            id: z.number().int().positive(),
          })
          .optional(),
        form_field_answers: z.record(z.unknown()).optional(),
      }),
    },
    async (input) => {
      const result = await novacalFetch(env, apiKey, "/v1/events", {
        method: "POST",
        body: JSON.stringify(input),
      });
      return {
        content: [{ type: "text", text: jsonText(result.data) }],
        structuredContent: { result: result.data },
      };
    },
  );

  return server;
}

class McpApiHandler extends WorkerEntrypoint<Env> {
  async fetch(request: Request) {
    const session = (this.ctx as ExecutionContext & { props?: OAuthSessionProps }).props;
    if (!session?.userId) {
      return json(
        { error: "Missing authenticated user session." },
        { status: 401 },
      );
    }

    const credential = await getCredential(this.env, session.userId);
    if (!credential) {
      return json(
        {
          error:
            "No NovaCal API key is stored for this user. Reconnect and submit your key again.",
        },
        { status: 403 },
      );
    }

    const server = createServer(this.env, credential.api_key, session);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    await server.connect(transport);
    return transport.handleRequest(request);
  }
}

const defaultHandler = {
  async fetch(request: Request, env: unknown) {
    const typedEnv = env as Env;
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return json({
        name: "NovaCal MCP Server",
        status: "ok",
        endpoint: "/mcp",
        auth: "oauth",
      });
    }

    if (url.pathname === "/health") {
      return json({ ok: true });
    }

    if (url.pathname === "/authorize") {
      const oauthRequest = await typedEnv.OAUTH_PROVIDER.parseAuthRequest(request);
      const client = await typedEnv.OAUTH_PROVIDER.lookupClient(oauthRequest.clientId);
      const clientName = client?.clientName ?? "Unknown MCP client";

      if (request.method === "GET") {
        return new Response(
          renderAuthorizePage({
            clientName,
            requestedScopes: oauthRequest.scope,
            oauthRequest,
          }),
          {
            headers: {
              "Content-Type": "text/html; charset=utf-8",
            },
          },
        );
      }

      if (request.method === "POST") {
        const formData = await request.formData();
        const apiKey = String(formData.get("api_key") ?? "").trim();
        const formOauthRequest: OAuthRequest = {
          responseType: String(formData.get("response_type") ?? "code"),
          clientId: String(formData.get("client_id") ?? ""),
          redirectUri: String(formData.get("redirect_uri") ?? ""),
          scope: String(formData.get("scope") ?? "")
            .split(/\s+/)
            .map((value) => value.trim())
            .filter(Boolean),
          state: String(formData.get("state") ?? ""),
          codeChallenge: String(formData.get("code_challenge") ?? "") || undefined,
          codeChallengeMethod:
            String(formData.get("code_challenge_method") ?? "") || undefined,
        };

        if (!apiKey) {
          return new Response(
            renderAuthorizePage({
              clientName,
              requestedScopes: oauthRequest.scope,
              oauthRequest: formOauthRequest,
              error: "NovaCal API key is required.",
            }),
            {
              status: 400,
              headers: {
                "Content-Type": "text/html; charset=utf-8",
              },
            },
          );
        }

        try {
          const novacalUser = await fetchNovaCalUser(typedEnv, apiKey);
          const stored = await upsertCredential(typedEnv, apiKey, novacalUser);
          const grantedScope =
            formOauthRequest.scope.length > 0 ? formOauthRequest.scope : ["novacal"];

          const { redirectTo } = await typedEnv.OAUTH_PROVIDER.completeAuthorization({
            request: formOauthRequest,
            userId: stored.userId,
            metadata: {
              email: novacalUser.email ?? null,
              name: stored.props.name,
              novacalUserId: novacalUser.id,
            },
            scope: grantedScope,
            props: stored.props,
          });

          return Response.redirect(redirectTo, 302);
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : "Unable to verify that NovaCal API key.";

          return new Response(
            renderAuthorizePage({
              clientName,
              requestedScopes: oauthRequest.scope,
              oauthRequest: formOauthRequest,
              error: message,
              apiKey,
            }),
            {
              status: 401,
              headers: {
                "Content-Type": "text/html; charset=utf-8",
              },
            },
          );
        }
      }
    }

    return new Response("Not found", { status: 404 });
  },
};

export default new OAuthProvider({
  apiRoute: "/mcp",
  apiHandler: McpApiHandler,
  defaultHandler,
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/token",
  clientRegistrationEndpoint: "/register",
  scopesSupported: ["novacal"],
  allowImplicitFlow: false,
});
