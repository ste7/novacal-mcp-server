import { request } from "../api";
import type { Env, JsonValue } from "../types";

type ApiEnv = Pick<Env, "NOVACAL_API_BASE_URL">;

export type GetAvailabilityArgs = {
  event_type_id: number;
  start: string;
  end: string;
  timezone?: string;
};

export async function getAvailability(
  env: ApiEnv,
  apiKey: string,
  args: GetAvailabilityArgs,
): Promise<JsonValue> {
  const query = new URLSearchParams({
    event_type_id: String(args.event_type_id),
    start: args.start,
    end: args.end,
    timezone: args.timezone ?? "UTC",
  });

  const result = await request(
    env,
    apiKey,
    `/v1/availability?${query.toString()}`,
  );
  return result.data;
}
