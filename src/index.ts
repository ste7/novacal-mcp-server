import { WorkerEntrypoint } from "cloudflare:workers";
import {
  type AuthRequest,
  OAuthProvider,
} from "@cloudflare/workers-oauth-provider";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { response } from "./api";
import {
  fetchNovacalUser,
  getCredential,
  renderAuthorizePage,
  upsertCredential,
} from "./auth";
import { buildMcpServer } from "./mcp";
import type { Env, OAuthSessionProps } from "./types";

const SCOPES_SUPPORTED = ["novacal"];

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

    const server = buildMcpServer(this.env, credential.api_key, session);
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

    // RFC 9728 protected resource metadata. Clients try both the bare path and
    // the one suffixed with the resource's path. OAuthProvider only adds CORS
    // to routes it owns, so this handler sets its own.
    if (
      url.pathname === "/.well-known/oauth-protected-resource" ||
      url.pathname === "/.well-known/oauth-protected-resource/mcp"
    ) {
      const corsHeaders = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers":
          "Authorization, Content-Type, MCP-Protocol-Version",
      };

      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: { ...corsHeaders, "Content-Length": "0" },
        });
      }

      return response(
        {
          resource: new URL("/mcp", url).toString(),
          authorization_servers: [url.origin],
          scopes_supported: SCOPES_SUPPORTED,
          bearer_methods_supported: ["header"],
          resource_name: "Novacal MCP Server",
        },
        { headers: corsHeaders },
      );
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
  scopesSupported: SCOPES_SUPPORTED,
  allowImplicitFlow: false,
});
