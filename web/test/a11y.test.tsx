import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { FakeWebSocket, jsonResponse, makeBall, makeScoreboard } from "./helpers";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("screen readers", () => {
  it("get a page heading and hear a wicket", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    vi.stubGlobal("fetch", async (url: string) =>
      jsonResponse(
        String(url).includes("scoreboard")
          ? { scoreboard: makeScoreboard() }
          : { balls: [makeBall(12, { isWicket: true })], leaderboard: [], messages: [] },
      ),
    );
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "Demo Match" })).toBeTruthy();
    expect(screen.getByTestId("announce").textContent).toContain("Wicket!");
  });
});
