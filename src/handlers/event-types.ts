import { request } from "../api";
import type { Env, JsonValue } from "../types";

type ApiEnv = Pick<Env, "NOVACAL_API_BASE_URL">;

export type GetEventTypesArgs = {
  scope?: "personal" | "team";
};

export async function getEventTypes(
  env: ApiEnv,
  apiKey: string,
  args: GetEventTypesArgs,
): Promise<JsonValue> {
  const query = new URLSearchParams();
  if (args.scope) {
    query.set("scope", args.scope);
  }

  const result = await request(
    env,
    apiKey,
    `/v1/event-types${query.size ? `?${query.toString()}` : ""}`,
  );
  return result.data;
}

export type GetEventTypeArgs = {
  id: number;
};

export async function getEventType(
  env: ApiEnv,
  apiKey: string,
  args: GetEventTypeArgs,
): Promise<JsonValue> {
  const result = await request(
    env,
    apiKey,
    `/v1/event-types/${encodeURIComponent(args.id)}`,
  );
  return result.data;
}

export type CreateEventTypeArgs = {
  name: string;
  slug: string;
  type: "one_on_one" | "group" | "round_robin" | "collective";
  duration: number;
  hidden_from_profile: boolean;
  color: string;
  description?: string;
  max_group_size?: number;
  redirect_enabled?: boolean;
  redirect_url?: string;
  time_slot_interval?: number;
  buffer_time_before_event?: number;
  buffer_time_after_event?: number;
  min_scheduling_notice?: number;
  min_scheduling_notice_type?: "minutes" | "hours" | "days";
  team_id?: number;
};

export async function createEventType(
  env: ApiEnv,
  apiKey: string,
  args: CreateEventTypeArgs,
): Promise<JsonValue> {
  const result = await request(env, apiKey, "/v1/event-types", {
    method: "POST",
    body: JSON.stringify(args),
  });
  return result.data;
}
