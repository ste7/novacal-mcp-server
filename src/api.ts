import type { Env, JsonValue } from "./types";

export class UpstreamApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "UpstreamApiError";
    this.status = status;
  }
}

export function jsonText(data: unknown) {
  return JSON.stringify(data, null, 2);
}

export function response(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data, null, 2), {
    ...init,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...(init?.headers ?? {}),
    },
  });
}

export async function request(
  env: Pick<Env, "NOVACAL_API_BASE_URL">,
  apiKey: string,
  path: string,
  init?: RequestInit,
) {
  let res: Response;
  try {
    res = await fetch(`${env.NOVACAL_API_BASE_URL}${path}`, {
      ...init,
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Novacal-Client": "mcp",
        ...(init?.headers ?? {}),
      },
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new UpstreamApiError(
        0,
        "Novacal API request timed out after 30s. Try again shortly.",
      );
    }
    throw error;
  }

  if (res.status === 204) {
    return { status: res.status, data: null as JsonValue };
  }

  const text = await res.text();
  const data = text ? (JSON.parse(text) as JsonValue) : null;

  if (!res.ok) {
    throw new UpstreamApiError(
      res.status,
      `Novacal API request failed (${res.status}): ${jsonText(data)}`,
    );
  }

  return { status: res.status, data };
}
