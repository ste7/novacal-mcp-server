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
  it("PUTs to the event path with id stripped from the body", async () => {
    const fn = mockFetch({ ok: true });

    await rescheduleEvent(testEnv, "k", {
      id: bookingId,
      start: "2026-05-29T09:00:00Z",
      end: "2026-05-29T09:30:00Z",
      timezone: "Europe/Belgrade",
      time_format: 12,
    });

    const [url, init] = fetchCall(fn);
    expect(url).toBe(`https://api.test/v1/events/${bookingId}`);
    expect(init.method).toBe("PUT");
    const body = JSON.parse(init.body as string);
    expect(body.id).toBeUndefined();
    expect(body).toEqual({
      start: "2026-05-29T09:00:00Z",
      end: "2026-05-29T09:30:00Z",
      timezone: "Europe/Belgrade",
      time_format: 12,
    });
  });
});
