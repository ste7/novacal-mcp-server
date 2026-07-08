import { afterEach, describe, expect, it, vi } from "vitest";
import { getAvailability } from "../../src/handlers/availability";
import { fetchCall, mockFetch, testEnv } from "../helpers";

afterEach(() => vi.unstubAllGlobals());

describe("getAvailability", () => {
  it("builds the query and defaults timezone to UTC", async () => {
    const fn = mockFetch({ data: [] });

    await getAvailability(testEnv, "k", {
      event_type_id: 1,
      start: "2026-05-29",
      end: "2026-05-30",
    });

    const [rawUrl] = fetchCall(fn);
    const url = new URL(rawUrl);
    expect(url.pathname).toBe("/v1/availability");
    expect(url.searchParams.get("event_type_id")).toBe("1");
    expect(url.searchParams.get("start")).toBe("2026-05-29");
    expect(url.searchParams.get("end")).toBe("2026-05-30");
    expect(url.searchParams.get("timezone")).toBe("UTC");
  });

  it("uses the provided timezone", async () => {
    const fn = mockFetch({ data: [] });

    await getAvailability(testEnv, "k", {
      event_type_id: 1,
      start: "2026-05-29",
      end: "2026-05-30",
      timezone: "Europe/Amsterdam",
    });

    const [rawUrl] = fetchCall(fn);
    expect(new URL(rawUrl).searchParams.get("timezone")).toBe("Europe/Amsterdam");
  });

  it("returns the response body", async () => {
    mockFetch({ data: [{ start: "2026-05-29T09:00:00Z" }] });

    const out = await getAvailability(testEnv, "k", {
      event_type_id: 1,
      start: "2026-05-29",
      end: "2026-05-30",
    });

    expect(out).toEqual({ data: [{ start: "2026-05-29T09:00:00Z" }] });
  });
});
