import { vi } from "vitest";
import type { Env } from "../src/types";

/** Minimal env for the API client / handlers — only the base URL is read. */
export const testEnv: Pick<Env, "NOVACAL_API_BASE_URL"> = {
  NOVACAL_API_BASE_URL: "https://api.test",
};

/**
 * Stub the global `fetch` with a single JSON (or empty) response.
 * Returns the mock so tests can assert on the URL / init it was called with.
 */
export function mockFetch(body: unknown, status = 200) {
  const fn = vi.fn().mockResolvedValue(
    new Response(body === null ? null : JSON.stringify(body), { status }),
  );
  vi.stubGlobal("fetch", fn);
  return fn;
}

/** Stub `fetch` so it rejects, e.g. to simulate a network failure or timeout. */
export function mockFetchReject(error: unknown) {
  const fn = vi.fn().mockRejectedValue(error);
  vi.stubGlobal("fetch", fn);
  return fn;
}

/** The `[url, init]` a stubbed fetch was called with. */
export function fetchCall(fn: ReturnType<typeof vi.fn>): [string, RequestInit] {
  const [url, init] = fn.mock.calls[0] as [string, RequestInit];
  return [url, init];
}
