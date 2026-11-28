import { z } from "zod";
import { request } from "../api";
import type { Env, JsonValue } from "../types";

type ApiEnv = Pick<Env, "NOVACAL_API_BASE_URL">;

export type GetEventsArgs = {
  start?: string;
  end?: string;
  status?: "active" | "canceled";
  order_direction?: "asc" | "desc";
  page?: number;
  per_page?: number;
};

/** The API compares these values to UTC database columns, so send plain UTC. */
function toUtcDateTime(value: string): string {
  return new Date(value).toISOString().slice(0, 19).replace("T", " ");
}

export async function getEvents(
  env: ApiEnv,
  apiKey: string,
  args: GetEventsArgs = {},
): Promise<JsonValue> {
  const query = new URLSearchParams();
  if (args.start) {
    query.set("start", toUtcDateTime(args.start));
  }
  if (args.end) {
    query.set("end", toUtcDateTime(args.end));
  }
  if (args.status) {
    query.set("status", args.status);
  }
  if (args.order_direction) {
    query.set("order_direction", args.order_direction);
  }
  if (args.page) {
    query.set("page", String(args.page));
  }
  if (args.per_page) {
    query.set("per_page", String(args.per_page));
  }

  const result = await request(
    env,
    apiKey,
    `/v1/events${query.size ? `?${query.toString()}` : ""}`,
  );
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
  id: string;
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
  id: string;
  start: string;
  end: string;
  timezone: string;
  time_format: 12 | 24;
  user_role?: "host" | "booker";
  form_field_answers?: Record<string, unknown>;
};

const bookingResponse = z.object({
  data: z.object({
    // PHP serializes an empty answer map as [].
    form_field_answers: z.union([z.record(z.unknown()), z.tuple([])]),
  }),
});

export async function rescheduleEvent(
  env: ApiEnv,
  apiKey: string,
  args: RescheduleEventArgs,
): Promise<JsonValue> {
  const { id, ...input } = args;

  const path = `/v1/events/${encodeURIComponent(id)}`;
  const existing = await request(env, apiKey, path);
  const booking = bookingResponse.parse(existing.data).data;
  const result = await request(env, apiKey, path, {
    method: "PUT",
    body: JSON.stringify({
      ...input,
      form_field_answers: {
        ...booking.form_field_answers,
        ...input.form_field_answers,
      },
    }),
  });
  return result.data;
}
