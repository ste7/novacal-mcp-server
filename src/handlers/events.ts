import { request } from "../api";
import type { Env, JsonValue } from "../types";

type ApiEnv = Pick<Env, "NOVACAL_API_BASE_URL">;

export async function getEvents(
  env: ApiEnv,
  apiKey: string,
): Promise<JsonValue> {
  const result = await request(env, apiKey, "/v1/events");
  return result.data;
}

export type CreateEventArgs = {
  event_type_id: number;
  start: string;
  end: string;
  timezone: string;
  time_format: 12 | 24;
  location?: { id: number };
  form_field_answers?: Record<string, unknown>;
};

export async function createEvent(
  env: ApiEnv,
  apiKey: string,
  args: CreateEventArgs,
): Promise<JsonValue> {
  const result = await request(env, apiKey, "/v1/events", {
    method: "POST",
    body: JSON.stringify(args),
  });
  return result.data;
}

export type CancelEventArgs = {
  id: number;
  cancellation_reason?: string;
};

export async function cancelEvent(
  env: ApiEnv,
  apiKey: string,
  args: CancelEventArgs,
): Promise<JsonValue> {
  const body =
    args.cancellation_reason === undefined
      ? {}
      : { cancellation_reason: args.cancellation_reason };

  const result = await request(
    env,
    apiKey,
    `/v1/events/${encodeURIComponent(args.id)}/cancel`,
    {
      method: "PUT",
      body: JSON.stringify(body),
    },
  );
  return result.data;
}

export type RescheduleEventArgs = {
  id: number;
  start: string;
  end: string;
  timezone: string;
  time_format: 12 | 24;
  user_role?: "host" | "booker";
  form_field_answers?: Record<string, unknown>;
};

export async function rescheduleEvent(
  env: ApiEnv,
  apiKey: string,
  args: RescheduleEventArgs,
): Promise<JsonValue> {
  const { id, ...input } = args;

  const result = await request(
    env,
    apiKey,
    `/v1/events/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    },
  );
  return result.data;
}
