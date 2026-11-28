import { request } from "../api";
import type { Env, JsonValue } from "../types";

type ApiEnv = Pick<Env, "NOVACAL_API_BASE_URL">;

export type GetSlotsArgs = {
  event_type_id: number;
  start: string;
  end: string;
  timezone?: string;
  duration?: number;
};

export async function getSlots(
  env: ApiEnv,
  apiKey: string,
  args: GetSlotsArgs,
): Promise<JsonValue> {
  const query = new URLSearchParams({
    start: args.start,
    end: args.end,
    timezone: args.timezone ?? "UTC",
  });
  if (args.duration) {
    query.set("duration", String(args.duration));
  }

  const result = await request(
    env,
    apiKey,
    `/v1/event-types/${encodeURIComponent(args.event_type_id)}/slots?${query.toString()}`,
  );
  return result.data;
}
