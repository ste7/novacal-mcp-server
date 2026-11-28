import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cancelEvent,
  createEvent,
  getEvents,
  rescheduleEvent,
} from "../../src/handlers/events";
import { fetchCall, mockFetch, testEnv } from "../helpers";

const bookingId = "bcd15a20-d2d1-42ff-9419-55d5872d71c8";

afterEach(() => vi.unstubAllGlobals());

describe("getEvents", () => {
  it("GETs /v1/events and returns the body", async () => {
    const fn = mockFetch({ data: [{ id: bookingId }] });

    const out = await getEvents(testEnv, "k");

    expect(fetchCall(fn)[0]).toBe("https://api.test/v1/events");
    expect(out).toEqual({ data: [{ id: bookingId }] });
  });

  it("sends filters as query params with the dates converted to UTC", async () => {
    const fn = mockFetch({ data: [] });

    await getEvents(testEnv, "k", {
      start: "2026-11-29T00:00:00+01:00",
      end: "2026-11-30T00:00:00+01:00",
      status: "active",
      order_direction: "desc",
      page: 2,
      per_page: 50,
    });

    const url = new URL(fetchCall(fn)[0]);
    expect(url.pathname).toBe("/v1/events");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      start: "2026-11-28 23:00:00",
      end: "2026-11-29 23:00:00",
      status: "active",
      order_direction: "desc",
      page: "2",
      per_page: "50",
    });
  });
});

describe("createEvent", () => {
  it("POSTs the booking body as JSON", async () => {
    const fn = mockFetch({ id: bookingId });
    const input = {
      event_type_id: 1,
      start: "2026-05-29T09:00:00Z",
      end: "2026-05-29T09:30:00Z",
      timezone: "UTC",
      time_format: 24 as const,
    };

    await createEvent(testEnv, "k", input);

    const [url, init] = fetchCall(fn);
    expect(url).toBe("https://api.test/v1/events");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual(input);
  });
});

describe("cancelEvent", () => {
  it("PUTs an empty body when no reason is given", async () => {
    const fn = mockFetch({ ok: true });

    await cancelEvent(testEnv, "k", { id: bookingId });

    const [url, init] = fetchCall(fn);
    expect(url).toBe(`https://api.test/v1/events/${bookingId}/cancel`);
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({});
  });

  it("includes cancellation_reason when provided", async () => {
    const fn = mockFetch({ ok: true });

    await cancelEvent(testEnv, "k", {
      id: bookingId,
      cancellation_reason: "sick",
    });

    const [, init] = fetchCall(fn);
    expect(JSON.parse(init.body as string)).toEqual({
      cancellation_reason: "sick",
    });
  });
});

describe("rescheduleEvent", () => {
  const eventUrl = `https://api.test/v1/events/${bookingId}`;
  const move = {
    start: "2026-11-30T03:30:00Z",
    end: "2026-11-30T04:00:00Z",
    timezone: "Europe/Belgrade",
    time_format: 24 as const,
  };
  const saved = {
    name: "Review Guest",
    email: "review@example.com",
    topics: ["Design", "Planning"],
  };

  it.each([
    { label: "time-only move", saved, changes: {}, expected: saved },
    {
      label: "explicit answer change",
      saved,
      changes: { form_field_answers: { topics: [] } },
      expected: { ...saved, topics: [] },
    },
    { label: "empty saved answers", saved: [], changes: {}, expected: {} },
  ])("sends the correct booking answers for a $label", async (scenario) => {
    const updated = { data: { id: bookingId, start: move.start } };
    const fn = mockFetch(updated);
    fn.mockResolvedValueOnce(
      Response.json({
        data: { id: bookingId, form_field_answers: scenario.saved },
      }),
    );

    const result = await rescheduleEvent(testEnv, "k", {
      id: bookingId,
      ...move,
      ...scenario.changes,
    });

    expect(fn).toHaveBeenCalledTimes(2);
    const [[readUrl, read], [writeUrl, write]] = fn.mock.calls;
    expect(readUrl).toBe(eventUrl);
    expect(read.method ?? "GET").toBe("GET");
    expect(writeUrl).toBe(eventUrl);
    expect(write.method).toBe("PUT");
    expect(JSON.parse(write.body)).toEqual({
      ...move,
      form_field_answers: scenario.expected,
    });
    expect(result).toEqual(updated);
  });

  it("stops before updating when the booking lookup fails", async () => {
    const fn = mockFetch({ error: "Resource not found" }, 404);
    await expect(
      rescheduleEvent(testEnv, "k", { id: bookingId, ...move }),
    ).rejects.toMatchObject({ status: 404 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fetchCall(fn)[1].method ?? "GET").toBe("GET");
  });
});
