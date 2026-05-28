import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { WorkerEntrypoint } from "cloudflare:workers";
import { z } from "zod";
import {
  fetchNovaCalUser,
  getCredential,
  renderAuthorizePage,
  upsertCredential,
} from "./auth";
import type { Env, JsonValue, OAuthRequest, OAuthSessionProps } from "./types";

function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data, null, 2), {
    ...init,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...(init?.headers ?? {}),
    },
  });
}

function jsonText(data: unknown) {
  return JSON.stringify(data, null, 2);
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
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      "Content-Type": "application/json",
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
