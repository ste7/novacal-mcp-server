import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchNovacalUser,
  getCredential,
  upsertCredential,
} from "../src/auth";
import type { Env } from "../src/types";
import { mockFetch, testEnv } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/**
 * Minimal D1 stand-in: captures the values bound to the prepared statement and
 * returns a fixed row from `.first()`. Enough to test param mapping and the
 * read/write shape without a real SQLite engine.
 */
function mockDb(firstResult: unknown = null) {
  const bind = vi.fn();
  const run = vi.fn().mockResolvedValue({ success: true });
  const first = vi.fn().mockResolvedValue(firstResult);
  const prepare = vi.fn().mockReturnValue({
    bind: (...args: unknown[]) => {
      bind(...args);
      return { run, first };
    },
  });
  return { db: { DB: { prepare } } as unknown as Env, bind, run, first };
}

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

describe("upsertCredential", () => {
  it("binds the mapped credential fields and returns session props", async () => {
    const { db, bind } = mockDb();
    const user = {
      id: 42,
      first_name: "Ada",
      last_name: "Lovelace",
      email: "ada@x.com",
      timezone: "Europe/London",
    };

    const result = await upsertCredential(db, "secret-key", user);

    expect(bind).toHaveBeenCalledWith(
      "novacal_42",
      42,
      "ada@x.com",
      "Ada Lovelace",
      "secret-key",
      expect.any(String),
    );
    expect(result.userId).toBe("novacal_42");
    expect(result.props).toMatchObject({
      userId: "novacal_42",
      novacalUserId: 42,
      email: "ada@x.com",
      name: "Ada Lovelace",
      timezone: "Europe/London",
    });
  });

  it("falls back to email then a generated name when names are missing", async () => {
    const { db, bind } = mockDb();

    await upsertCredential(db, "k", { id: 7, email: "solo@x.com" });

    expect(bind).toHaveBeenCalledWith(
      "novacal_7",
      7,
      "solo@x.com",
      "solo@x.com",
      "k",
      expect.any(String),
    );
  });
});

describe("getCredential", () => {
  it("returns the stored row for a user", async () => {
    const row = {
      user_id: "novacal_42",
      novacal_user_id: 42,
      email: "ada@x.com",
      full_name: "Ada Lovelace",
      api_key: "secret-key",
    };
    const { db, bind } = mockDb(row);

    const out = await getCredential(db, "novacal_42");

    expect(out).toEqual(row);
    expect(bind).toHaveBeenCalledWith("novacal_42");
  });

  it("returns null when no row exists", async () => {
    const { db } = mockDb(null);

    const out = await getCredential(db, "missing");

    expect(out).toBeNull();
  });
});
