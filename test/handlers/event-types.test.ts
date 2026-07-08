import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createEventType,
  getEventType,
  getEventTypes,
} from "../../src/handlers/event-types";
import { fetchCall, mockFetch, testEnv } from "../helpers";

afterEach(() => vi.unstubAllGlobals());

describe("getEventTypes", () => {
  it("omits the query string when no scope is given", async () => {
    const fn = mockFetch({ data: [] });

    await getEventTypes(testEnv, "k", {});

    const [url] = fetchCall(fn);
    expect(url).toBe("https://api.test/v1/event-types");
  });

  it("adds scope to the query string", async () => {
    const fn = mockFetch({ data: [] });

    await getEventTypes(testEnv, "k", { scope: "team" });

    const [url] = fetchCall(fn);
    expect(url).toBe("https://api.test/v1/event-types?scope=team");
  });

  it("unwraps and returns the response body", async () => {
    mockFetch({ data: [{ id: 1 }] });

    const out = await getEventTypes(testEnv, "k", {});

    expect(out).toEqual({ data: [{ id: 1 }] });
  });
});

describe("getEventType", () => {
  it("encodes the id into the path", async () => {
    const fn = mockFetch({ id: 5 });

    await getEventType(testEnv, "k", { id: 5 });

    const [url] = fetchCall(fn);
    expect(url).toBe("https://api.test/v1/event-types/5");
  });
});

describe("createEventType", () => {
  it("POSTs the input as a JSON body", async () => {
    const fn = mockFetch({ id: 9 });
    const input = {
      name: "Intro call",
      slug: "intro",
      type: "one_on_one" as const,
      duration: 30,
      hidden_from_profile: false,
      color: "#3366ff",
    };

    await createEventType(testEnv, "k", input);

    const [url, init] = fetchCall(fn);
    expect(url).toBe("https://api.test/v1/event-types");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual(input);
  });
});
