import { afterEach, describe, expect, it, vi } from "vitest";
import { request, UpstreamApiError } from "../src/api";
import { fetchCall, mockFetch, mockFetchReject, testEnv } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("request", () => {
  it("sends the bearer token and JSON headers and returns parsed data", async () => {
    const fn = mockFetch({ ok: true });

    const result = await request(testEnv, "key-123", "/v1/events");

    expect(result).toEqual({ status: 200, data: { ok: true } });
    const [url, init] = fetchCall(fn);
    expect(url).toBe("https://api.test/v1/events");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer key-123");
    expect(headers.Accept).toBe("application/json");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["X-Novacal-Client"]).toBe("mcp");
  });

  it("passes an AbortSignal so the request can time out", async () => {
    const fn = mockFetch({});

    await request(testEnv, "key", "/v1/events");

    const [, init] = fetchCall(fn);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("returns null data for 204 without reading the body", async () => {
    mockFetch(null, 204);

    const result = await request(testEnv, "key", "/v1/events");

    expect(result).toEqual({ status: 204, data: null });
  });

  it("returns null data for an empty body", async () => {
    mockFetch(null, 200);

    const result = await request(testEnv, "key", "/v1/events");

    expect(result.data).toBeNull();
  });

  it("throws UpstreamApiError carrying the status on a failed response", async () => {
    mockFetch({ message: "not found" }, 404);

    await expect(request(testEnv, "key", "/v1/events")).rejects.toMatchObject({
      name: "UpstreamApiError",
      status: 404,
    });
  });

  it("includes the status code in the error message", async () => {
    mockFetch({ message: "bad" }, 422);

    await expect(request(testEnv, "key", "/v1/events")).rejects.toThrow(/422/);
  });

  it("is an instance of UpstreamApiError on failure", async () => {
    mockFetch({}, 500);

    await expect(request(testEnv, "key", "/v1/events")).rejects.toBeInstanceOf(
      UpstreamApiError,
    );
  });

  it("converts a fetch timeout into an UpstreamApiError with status 0", async () => {
    const timeout = Object.assign(new Error("timed out"), {
      name: "TimeoutError",
    });
    mockFetchReject(timeout);

    await expect(request(testEnv, "key", "/v1/events")).rejects.toMatchObject({
      name: "UpstreamApiError",
      status: 0,
    });
  });

  it("rethrows non-timeout fetch errors unchanged", async () => {
    const netError = new TypeError("network down");
    mockFetchReject(netError);

    await expect(request(testEnv, "key", "/v1/events")).rejects.toBe(netError);
  });
});
