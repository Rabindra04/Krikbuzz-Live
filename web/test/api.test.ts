import { describe, expect, it, vi } from "vitest";
import { api, ApiError, liveUrl } from "../src/api";
import { jsonResponse } from "./helpers";

describe("api", () => {
  it("sends JSON and the Bearer token", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await api("/api/x", { method: "POST", body: { a: 1 }, token: "abc" });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/x");
    expect(init?.body).toBe('{"a":1}');
    expect(init?.headers).toMatchObject({ "Content-Type": "application/json", Authorization: "Bearer abc" });
  });

  it("turns the server's { error, code } into an ApiError", async () => {
    vi.stubGlobal("fetch", async () => jsonResponse({ error: "Wrong email or password", code: "invalid_credentials" }, 401));
    const err = await api("/api/auth/login").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 401, message: "Wrong email or password", code: "invalid_credentials" });
  });

  it("gives a clear message when the server cannot be reached", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    const err = (await api("/api/health").catch((e) => e)) as ApiError;
    expect(err).toMatchObject({ status: 0 });
    expect(err.message).toMatch(/cannot reach the server/i);
  });

  it("builds the WebSocket address with matchId and since", () => {
    const url = new URL(liveUrl("demo", 40));
    expect(url.protocol).toBe("ws:");
    expect(url.pathname).toBe("/ws");
    expect(url.searchParams.get("matchId")).toBe("demo");
    expect(url.searchParams.get("since")).toBe("40");
  });
});
