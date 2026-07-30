import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSessionProps, fetchNovacalUser } from "../src/auth";
import type { Env } from "../src/types";
import { mockFetch, testEnv } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("fetchNovacalUser", () => {
  it("returns the user on a valid payload", async () => {
    mockFetch({ success: true, data: { id: 42, email: "ada@x.com" } });

    const user = await fetchNovacalUser(testEnv as Env, "k");

    expect(user).toEqual({ id: 42, email: "ada@x.com" });
  });

  it("throws when the payload has no user id", async () => {
    mockFetch({ success: true, data: {} });

    await expect(fetchNovacalUser(testEnv as Env, "k")).rejects.toThrow(
      /unexpected user payload/i,
    );
  });

  it("surfaces an UpstreamApiError when the API rejects the key", async () => {
    mockFetch({ message: "unauthorized" }, 401);

    await expect(fetchNovacalUser(testEnv as Env, "k")).rejects.toMatchObject({
      name: "UpstreamApiError",
      status: 401,
    });
  });
});

describe("buildSessionProps", () => {
  it("maps the user onto session props and carries the API key", () => {
    const props = buildSessionProps("secret-key", {
      id: 42,
      first_name: "Ada",
      last_name: "Lovelace",
      email: "ada@x.com",
      timezone: "Europe/London",
    });

    expect(props).toEqual({
      userId: "novacal_42",
      novacalUserId: 42,
      email: "ada@x.com",
      name: "Ada Lovelace",
      timezone: "Europe/London",
      apiKey: "secret-key",
    });
  });

  it("falls back to email then a generated name when names are missing", () => {
    expect(buildSessionProps("k", { id: 7, email: "solo@x.com" }).name).toBe(
      "solo@x.com",
    );
    expect(buildSessionProps("k", { id: 7 }).name).toBe("Novacal user 7");
  });

  it("defaults optional fields to null", () => {
    expect(buildSessionProps("k", { id: 7 })).toMatchObject({
      email: null,
      timezone: null,
    });
  });
});
