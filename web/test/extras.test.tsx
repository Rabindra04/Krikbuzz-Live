import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { AuthProvider } from "../src/auth";
import { Ask } from "../src/components/Ask";
import { keyBytes } from "../src/components/WicketAlerts";
import { readMatch, saveMatch } from "../src/live/offline";
import { FakeWebSocket, jsonResponse, makeBall, makeScoreboard } from "./helpers";

const user = { id: "u1", email: "a@b.co", name: "Asha", role: "fan", createdAt: "2026-12-27T00:00:00.000Z" };

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("offline scorecard", () => {
  it("saves and reads back one match", () => {
    saveMatch("demo", makeScoreboard(), [makeBall(1)], 123);
    expect(readMatch("demo")?.savedAt).toBe(123);
    expect(readMatch("other")).toBeNull();
    localStorage.setItem("krikbuzz.match.demo", "not json");
    expect(readMatch("demo")).toBeNull();
  });

  it("shows the saved scorecard without a network, then goes live when it returns", async () => {
    vi.useFakeTimers();
    FakeWebSocket.reset();
    saveMatch("demo", makeScoreboard({ runs: 77 }), [makeBall(12)]);
    let online = false;
    vi.stubGlobal("WebSocket", FakeWebSocket);
    vi.stubGlobal("fetch", async (url: string) => {
      if (!online) throw new TypeError("offline");
      if (url.endsWith("/scoreboard")) return jsonResponse({ scoreboard: makeScoreboard({ runs: 90, lastSeq: 20 }) });
      if (url.includes("/balls")) return jsonResponse({ balls: [makeBall(20)] });
      return jsonResponse({ leaderboard: [], me: null, messages: [], summaries: [] });
    });
    render(<App />);
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByText(/Showing the scorecard saved at/)).toBeTruthy();
    expect(FakeWebSocket.instances).toHaveLength(0);

    online = true;
    await act(() => vi.advanceTimersByTimeAsync(5100));
    expect(screen.queryByText(/Showing the scorecard saved at/)).toBeNull();
    expect(FakeWebSocket.latest.since).toBe("20");
  });
});

describe("voice ask", () => {
  it("sends what was heard and reads the answer aloud", async () => {
    localStorage.setItem("krikbuzz.token", "t");
    const spoken: string[] = [];
    let heard: any;
    class Mic {
      onresult: any;
      onend: any;
      start() {
        heard = this;
      }
      abort() {}
    }
    vi.stubGlobal("webkitSpeechRecognition", Mic);
    vi.stubGlobal("speechSynthesis", { cancel() {}, speak: (u: { text: string }) => spoken.push(u.text) });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        constructor(public text: string) {}
      },
    );
    const bodies: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.endsWith("/ask")) {
        bodies.push(String(init?.body));
        return jsonResponse({ answer: "Asha leads." });
      }
      return jsonResponse({ user });
    });
    render(
      <AuthProvider>
        <Ask matchId="demo" onLogin={() => {}} />
      </AuthProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Ask by voice" }));
    act(() => heard.onresult({ results: [[{ transcript: "who leads" }]] }));
    expect(await screen.findByText("Asha leads.")).toBeTruthy();
    expect(bodies).toEqual(['{"question":"who leads"}']);
    expect(spoken).toEqual(["Asha leads."]);
  });
});

describe("wicket alerts", () => {
  it("turns the server key into bytes", () => {
    expect([...keyBytes("AQID_w")]).toEqual([1, 2, 3, 255]);
  });
});
