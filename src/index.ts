import { WorkerEntrypoint } from "cloudflare:workers";
import {
  type AuthRequest,
  OAuthProvider,
} from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { version } from "../package.json";
import { request, response } from "./api";
import {
  fetchNovacalUser,
  getCredential,
  renderAuthorizePage,
  upsertCredential,
} from "./auth";
import { failedResult, okResult } from "./responses";
import type { Env, OAuthSessionProps } from "./types";

function createServer(env: Env, apiKey: string, session: OAuthSessionProps) {
  const timezone = session.timezone ?? "UTC";

  const server = new McpServer(
    {
      name: "novacal-mcp",
      version,
    },
    {
      instructions: `Use these tools to inspect event types, availability, and events in Novacal. The authenticated Novacal account is ${session.name}${session.email ? ` (${session.email})` : ""}. The authenticated Novacal account timezone is ${timezone}. Unless the user explicitly asks for a different timezone, interpret relative dates and times in ${timezone}, pass ${timezone} as the timezone argument when a tool accepts timezone, and present availability and booking times in ${timezone}. Do not present UTC times unless the user asks for UTC. When selecting an event type for a booking, call get_event_types with scope="personal" unless the user explicitly asks for a team, shared, collective, or round-robin event type.`,
    },
  );

  server.registerTool(
    "get_event_types",
    {
      title: "Get Event Types",
      description:
        "Get event types available to the authenticated Novacal account. Use scope='personal' for the account owner's event types, scope='team' for team event types, or omit scope to return both. Required: none. Optional: scope ('personal' or 'team'; omit to return both).",
      inputSchema: z.object({
        scope: z
          .enum(["personal", "team"])
          .optional()
          .describe(
            "Optional ownership filter. Use personal unless the user explicitly asks for a team/shared event type.",
          ),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async ({ scope }) => {
      try {
        const query = new URLSearchParams();

        if (scope) {
          query.set("scope", scope);
        }

        const result = await request(
          env,
          apiKey,
          `/v1/event-types${query.size ? `?${query.toString()}` : ""}`,
        );

        return okResult(result.data);
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "get_event_type",
    {
      title: "Get Event Type",
      description:
        "Fetch a single event type by numeric ID. Required: id (positive integer event type ID).",
      inputSchema: z.object({
        id: z.number().int().positive(),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async ({ id }) => {
      try {
        const result = await request(
          env,
          apiKey,
          `/v1/event-types/${encodeURIComponent(id)}`,
        );
        return okResult(result.data);
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "create_event_type",
    {
      title: "Create Event Type",
      description:
        "Create a Novacal event type. Required: name (1-55 chars), slug (1-80 chars), type (one_on_one, group, round_robin, or collective), duration (minutes, 1-1440), hidden_from_profile (boolean), color (hex string like #RRGGBB). Optional: description (up to 5000 chars), max_group_size (2-10), redirect_enabled (boolean), redirect_url (URL), time_slot_interval (minutes, 5-120), buffer_time_before_event (minutes, 0-120), buffer_time_after_event (minutes, 0-120), min_scheduling_notice (0-43200), min_scheduling_notice_type ('minutes', 'hours', or 'days'), team_id (positive integer).",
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
        min_scheduling_notice_type: z
          .enum(["minutes", "hours", "days"])
          .optional(),
        team_id: z.number().int().positive().optional(),
      }),
      annotations: {
        idempotentHint: false,
      },
    },
    async (input) => {
      try {
        const result = await request(env, apiKey, "/v1/event-types", {
          method: "POST",
          body: JSON.stringify(input),
        });
        return okResult(result.data);
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "get_availability",
    {
      title: "Get Availability",
      description:
        "Get availability ranges for an event type between two dates. The date range is start-inclusive and end-exclusive. For one calendar day, set end to the next day, e.g. start=2026-05-29 and end=2026-05-30. Using the same date for start and end is an empty range. Returned availability is converted to the requested IANA timezone, or UTC when timezone is omitted. Required: event_type_id (positive integer), start (date, YYYY-MM-DD), end (date, YYYY-MM-DD). Optional: timezone (IANA name, e.g. Europe/Amsterdam; defaults to UTC).",
      inputSchema: z.object({
        event_type_id: z.number().int().positive(),
        start: z
          .string()
          .date()
          .describe("Inclusive start date in YYYY-MM-DD format."),
        end: z
          .string()
          .date()
          .describe(
            "Exclusive end date in YYYY-MM-DD format. For one day, use the next calendar day. Same start and end means an empty range.",
          ),
        timezone: z
          .string()
          .min(1)
          .optional()
          .describe(
            "Optional IANA timezone for returned availability ranges, e.g. Europe/Amsterdam. Defaults to UTC.",
          ),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async ({ event_type_id, start, end, timezone = "UTC" }) => {
      try {
        const query = new URLSearchParams({
          event_type_id: String(event_type_id),
          start,
          end,
          timezone,
        });
        const result = await request(
          env,
          apiKey,
          `/v1/availability?${query.toString()}`,
        );
        return okResult(result.data);
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "get_events",
    {
      title: "Get Events",
      description:
        "Get events available to the authenticated Novacal account. Takes no arguments.",
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async () => {
      try {
        const result = await request(env, apiKey, "/v1/events");
        return okResult(result.data);
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "create_event",
    {
      title: "Create Event",
      description:
        "Book a new event using the Novacal public API. Required: event_type_id (positive integer), start (ISO 8601 datetime), end (ISO 8601 datetime), timezone (IANA name), time_format (12 or 24). Optional: location (object with id, a positive integer), form_field_answers (object mapping field IDs to answers).",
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
      annotations: {
        idempotentHint: false,
      },
    },
    async (input) => {
      try {
        const result = await request(env, apiKey, "/v1/events", {
          method: "POST",
          body: JSON.stringify(input),
        });
        return okResult(result.data);
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "cancel_event",
    {
      title: "Cancel Event",
      description:
        "Cancel a future Novacal event by ID. The event must belong to the authenticated Novacal account and must not have already started or passed. Required: id (positive integer event ID). Optional: cancellation_reason (up to 255 chars).",
      inputSchema: z.object({
        id: z
          .number()
          .int()
          .positive()
          .describe("Numeric ID of the event to cancel."),
        cancellation_reason: z
          .string()
          .max(255)
          .optional()
          .describe(
            "Optional reason for canceling the event, up to 255 characters.",
          ),
      }),
      annotations: {
        destructiveHint: true,
      },
    },
    async ({ id, cancellation_reason }) => {
      try {
        const body =
          cancellation_reason === undefined ? {} : { cancellation_reason };
        const result = await request(
          env,
          apiKey,
          `/v1/events/${encodeURIComponent(id)}/cancel`,
          {
            method: "PUT",
            body: JSON.stringify(body),
          },
        );
        return okResult(result.data);
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "reschedule_event",
    {
      title: "Reschedule Event",
      description:
        "Reschedule a future Novacal event by ID. The event must belong to the authenticated Novacal account, must not be canceled, and the new time must satisfy availability and scheduling notice rules. Required: id (positive integer event ID), start (ISO 8601 datetime), end (ISO 8601 datetime, after start), timezone (IANA name), time_format (12 or 24). Optional: user_role ('host' or 'booker'; defaults to booker), form_field_answers (object).",
      inputSchema: z.object({
        id: z
          .number()
          .int()
          .positive()
          .describe("Numeric ID of the event to reschedule."),
        start: z
          .string()
          .datetime()
          .describe("New event start datetime in ISO 8601 format."),
        end: z
          .string()
          .datetime()
          .describe(
            "New event end datetime in ISO 8601 format. Must be after start.",
          ),
        timezone: z
          .string()
          .min(1)
          .describe(
            "IANA timezone for the reschedule request, e.g. Europe/Belgrade.",
          ),
        time_format: z
          .union([z.literal(12), z.literal(24)])
          .describe("Preferred display time format for the rescheduled event."),
        user_role: z
          .union([z.literal("host"), z.literal("booker")])
          .optional()
          .describe(
            "Optional role perspective for the update. Defaults to booker.",
          ),
        form_field_answers: z
          .record(z.unknown())
          .optional()
          .describe(
            "Optional updated answers for event form fields shown during reschedule.",
          ),
      }),
      annotations: {
        idempotentHint: false,
      },
    },
    async ({ id, ...input }) => {
      try {
        const result = await request(
          env,
          apiKey,
          `/v1/events/${encodeURIComponent(id)}`,
          {
            method: "PUT",
            body: JSON.stringify(input),
          },
        );
        return okResult(result.data);
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  return server;
}

class McpApiHandler extends WorkerEntrypoint<Env, OAuthSessionProps> {
  async fetch(request: Request) {
    const session = this.ctx.props;
    if (!session?.userId) {
      return response(
        { error: "Missing authenticated user session." },
        { status: 401 },
      );
    }

    const credential = await getCredential(this.env, session.userId);
    if (!credential) {
      return response(
        {
          error:
            "No Novacal API key is stored for this user. Reconnect and submit your key again.",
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
      return response({
        name: "Novacal MCP Server",
        status: "ok",
        endpoint: "/mcp",
        auth: "oauth",
      });
    }

    if (url.pathname === "/health") {
      return response({ ok: true });
    }

    if (url.pathname === "/authorize") {
      const oauthRequest =
        await typedEnv.OAUTH_PROVIDER.parseAuthRequest(request);
      const client = await typedEnv.OAUTH_PROVIDER.lookupClient(
        oauthRequest.clientId,
      );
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
        const formOauthRequest: AuthRequest = {
          responseType: String(formData.get("response_type") ?? "code"),
          clientId: String(formData.get("client_id") ?? ""),
          redirectUri: String(formData.get("redirect_uri") ?? ""),
          scope: String(formData.get("scope") ?? "")
            .split(/\s+/)
            .map((value) => value.trim())
            .filter(Boolean),
          state: String(formData.get("state") ?? ""),
          codeChallenge:
            String(formData.get("code_challenge") ?? "") || undefined,
          codeChallengeMethod:
            String(formData.get("code_challenge_method") ?? "") || undefined,
        };

        if (!apiKey) {
          return new Response(
            renderAuthorizePage({
              clientName,
              requestedScopes: oauthRequest.scope,
              oauthRequest: formOauthRequest,
              error: "Novacal API key is required.",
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
          const novacalUser = await fetchNovacalUser(typedEnv, apiKey);
          const stored = await upsertCredential(typedEnv, apiKey, novacalUser);
          const grantedScope =
            formOauthRequest.scope.length > 0
              ? formOauthRequest.scope
              : ["novacal"];

          const { redirectTo } =
            await typedEnv.OAUTH_PROVIDER.completeAuthorization({
              request: formOauthRequest,
              userId: stored.userId,
              metadata: {
                email: novacalUser.email ?? null,
                name: stored.props.name,
                novacalUserId: novacalUser.id,
                timezone: stored.props.timezone,
              },
              scope: grantedScope,
              props: stored.props,
            });

          return Response.redirect(redirectTo, 302);
        } catch (error) {
          const message =
            error instanceof Error
              ? error.message
              : "Unable to verify that Novacal API key.";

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
