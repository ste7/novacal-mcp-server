import { afterEach, describe, expect, it, vi } from "vitest";
import { getSlots } from "../../src/handlers/slots";
import { fetchCall, mockFetch, testEnv } from "../helpers";

afterEach(() => vi.unstubAllGlobals());

describe("getSlots", () => {
  it("calls the slots endpoint and defaults timezone to UTC", async () => {
    const fn = mockFetch({ data: [] });

    await getSlots(testEnv, "k", {
      event_type_id: 1,
      start: "2026-05-29",
      end: "2026-05-29",
    });

    const url = new URL(fetchCall(fn)[0]);
    expect(url.pathname).toBe("/v1/event-types/1/slots");
    expect(url.searchParams.get("start")).toBe("2026-05-29");
    expect(url.searchParams.get("end")).toBe("2026-05-29");
    expect(url.searchParams.get("timezone")).toBe("UTC");
    expect(url.searchParams.has("duration")).toBe(false);
  });

  it("passes the timezone and duration", async () => {
    const fn = mockFetch({ data: [] });

    await getSlots(testEnv, "k", {
      event_type_id: 1,
      start: "2026-05-29",
      end: "2026-05-30",
      timezone: "Europe/Belgrade",
      duration: 60,
    });

    const url = new URL(fetchCall(fn)[0]);
    expect(url.searchParams.get("timezone")).toBe("Europe/Belgrade");
    expect(url.searchParams.get("duration")).toBe("60");
  });

  it("returns the response body", async () => {
    const body = {
      data: {
        slots: {
          "2026-05-29": [
            {
              start: "2026-05-29T04:00:00+02:00",
              end: "2026-05-29T04:30:00+02:00",
            },
          ],
        },
      },
    };
    mockFetch(body);

    const out = await getSlots(testEnv, "k", {
      event_type_id: 1,
      start: "2026-05-29",
      end: "2026-05-29",
    });

    expect(out).toEqual(body);
  });
});
