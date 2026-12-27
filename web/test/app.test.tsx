import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import type { Ball, Scoreboard } from "../src/types";
import { FakeWebSocket, jsonResponse, makeBall, makeScoreboard } from "./helpers";

/** A pretend API. Tests change these to decide what the server answers. */
const server = {
  scoreboard: makeScoreboard() as Scoreboard,
  balls: [] as Ball[],
  down: false,
  requests: [] as { path: string; body: unknown; auth: string | null }[],
};

beforeEach(() => {
  server.scoreboard = makeScoreboard();
  server.balls = Array.from({ length: 12 }, (_, i) => makeBall(i + 1));
  server.down = false;
  server.requests = [];
  FakeWebSocket.reset();
  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (server.down) throw new TypeError("Failed to fetch");
    const url = new URL(input, "http://localhost");
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? null;
    server.requests.push({ path: url.pathname, body, auth });

    if (url.pathname === "/api/matches/demo/scoreboard") return jsonResponse({ scoreboard: server.scoreboard });
    if (url.pathname === "/api/matches/demo/balls") {
      const since = Number(url.searchParams.get("since") ?? 0);
      return jsonResponse({ balls: server.balls.filter((b) => b.seq > since) });
    }
    const user = { id: "u1", email: "me@example.com", name: "Rabi", role: "fan", createdAt: "" };
    if (url.pathname === "/api/auth/login") {
      return body.password === "secret123"
        ? jsonResponse({ token: "tok", user })
        : jsonResponse({ error: "Wrong email or password", code: "invalid_credentials" }, 401);
    }
    if (url.pathname === "/api/auth/signup") return jsonResponse({ token: "tok", user }, 201);
    if (url.pathname === "/api/auth/me") {
      return auth === "Bearer tok"
        ? jsonResponse({ user })
        : jsonResponse({ error: "Your login is not valid any more, log in again", code: "unauthenticated" }, 401);
    }
    return jsonResponse({ error: "Not found" }, 404);
  });
});

const headline = () => document.querySelector(".score")!.textContent;

describe("match centre", () => {
  it("shows a loading state, then the scoreboard and the ball feed", async () => {
    render(<App />);
    expect(screen.getByText("Loading the match…")).toBeInTheDocument();

    const board = await screen.findByRole("region", { name: "Scoreboard" });
    expect(headline()).toBe("12/1");
    expect(within(board).getByText("Mumbai Mavericks")).toBeInTheDocument();
    expect(within(board).getByRole("rowheader", { name: /R\. Sharma/ })).toBeInTheDocument();

    const feed = screen.getByRole("region", { name: "Ball by ball" });
    expect(within(feed).getAllByRole("listitem")).toHaveLength(12);
    // The live connection starts after the last ball already on screen.
    expect(FakeWebSocket.latest.since).toBe("12");
  });

  it("shows a ball the moment it arrives, before the scoreboard is fetched again", async () => {
    render(<App />);
    await screen.findByRole("region", { name: "Scoreboard" });
    act(() => FakeWebSocket.latest.accept());
    expect(screen.getByRole("status")).toHaveTextContent("Live");

    // The scoreboard on the server is still the old one: the headline must follow the ball.
    await act(async () =>
      FakeWebSocket.latest.send(
        makeBall(13, { runsBat: 6, runs: 6, score: { runs: 18, wickets: 1, overs: "2.1", legalBalls: 13, runRate: 8.31 } }),
      ),
    );
    expect(headline()).toBe("18/1");
    expect(screen.getByText(/D\. Chahar to R\. Sharma, SIX/)).toBeInTheDocument();
  });

  it("catches up after losing the network: reconnects with the last seq, no gaps, no repeats", async () => {
    render(<App />);
    await screen.findByRole("region", { name: "Scoreboard" });
    act(() => FakeWebSocket.latest.accept());
    await act(async () => FakeWebSocket.latest.send(makeBall(13)));

    act(() => FakeWebSocket.latest.drop());
    expect(screen.getByRole("status")).toHaveTextContent(/reconnecting/i);

    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2), { timeout: 2000 });
    expect(FakeWebSocket.latest.since).toBe("13");

    await act(async () => {
      FakeWebSocket.latest.accept();
      // The hub replays the missed balls in order; a repeat must not show twice.
      for (const seq of [14, 15, 15, 16]) FakeWebSocket.latest.send(makeBall(seq));
    });
    const rows = within(screen.getByRole("region", { name: "Ball by ball" })).getAllByRole("listitem");
    expect(rows).toHaveLength(16);
    expect(screen.getByRole("status")).toHaveTextContent("Live");
  });

  it("shows one Live badge, and it turns into Reconnecting when the connection drops", async () => {
    render(<App />);
    await screen.findByRole("region", { name: "Scoreboard" });
    act(() => FakeWebSocket.latest.accept());
    expect(screen.getAllByText(/^live$/i)).toHaveLength(1);

    act(() => FakeWebSocket.latest.drop());
    expect(screen.queryByText(/^live$/i)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Reconnecting…");
  });

  it("between overs, shows the finished over as Last over and the coming bowler as Next bowler", async () => {
    server.scoreboard = makeScoreboard({ bowler: { name: "O. Pawar", overs: "0.0", runs: 0, wickets: 0 } });
    render(<App />);
    const board = await screen.findByRole("region", { name: "Scoreboard" });
    expect(within(board).getByText("Last over")).toBeInTheDocument();
    expect(within(board).getByText("Next bowler")).toBeInTheDocument();
    expect(within(board).getByText("Yet to bowl")).toBeInTheDocument();
    expect(within(board).getByText("2 of 20 overs")).toBeInTheDocument();
  });

  it("shows an empty state before the first ball", async () => {
    server.scoreboard = makeScoreboard({ lastSeq: 0, runs: 0, wickets: 0, overs: "0.0", thisOver: [], striker: null, nonStriker: null, bowler: null });
    server.balls = [];
    render(<App />);
    expect(await screen.findByText(/No balls yet/)).toBeInTheDocument();
    expect(FakeWebSocket.latest.since).toBe("0");
  });

  it("shows an error with a way to try again", async () => {
    server.down = true;
    render(<App />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/cannot reach the server/i);

    server.down = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("region", { name: "Scoreboard" })).toBeInTheDocument();
  });
});

describe("log in and sign up", () => {
  it("logs in, shows the name, and logs out again", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Log in" }));
    await user.type(screen.getByLabelText("Email"), "me@example.com");
    await user.type(screen.getByLabelText("Password"), "secret123");
    await user.keyboard("{Enter}");

    expect(await screen.findByText("Rabi")).toBeInTheDocument();
    expect(window.localStorage.getItem("krikbuzz.token")).toBe("tok");
    expect(await screen.findByRole("region", { name: "Scoreboard" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Log out" }));
    expect(screen.queryByText("Rabi")).not.toBeInTheDocument();
    expect(window.localStorage.getItem("krikbuzz.token")).toBeNull();
  });

  it("shows the server's message when the password is wrong", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Log in" }));
    await user.type(screen.getByLabelText("Email"), "me@example.com");
    await user.type(screen.getByLabelText("Password"), "nope-nope");
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong email or password");
  });

  it("checks a new account's details before sending them", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Log in" }));
    await user.click(screen.getByRole("button", { name: "Sign up", pressed: false }));
    await user.type(screen.getByLabelText("Name"), "Rabi");
    await user.type(screen.getByLabelText("Email"), "me@example.com");
    await user.type(screen.getByLabelText("Password"), "123");
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Password must be at least 6 characters");
    expect(server.requests.some((r) => r.path === "/api/auth/signup")).toBe(false);

    await user.type(screen.getByLabelText("Password"), "456");
    await user.keyboard("{Enter}");
    expect(await screen.findByText("Rabi")).toBeInTheDocument();
    expect(server.requests.find((r) => r.path === "/api/auth/signup")?.body).toEqual({
      name: "Rabi",
      email: "me@example.com",
      password: "123456",
    });
  });

  it("keeps a fan logged in after a reload, and forgets a login the server rejects", async () => {
    window.localStorage.setItem("krikbuzz.token", "tok");
    const first = render(<App />);
    expect(await screen.findByText("Rabi")).toBeInTheDocument();
    expect(server.requests.find((r) => r.path === "/api/auth/me")?.auth).toBe("Bearer tok");
    first.unmount();

    window.localStorage.setItem("krikbuzz.token", "expired");
    render(<App />);
    expect(await screen.findByRole("button", { name: "Log in" })).toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem("krikbuzz.token")).toBeNull());
  });
});

describe("look", () => {
  it("starts dark, switches to light with the button and remembers the choice", async () => {
    const user = userEvent.setup();
    const first = render(<App />);
    expect(document.documentElement.dataset.theme).toBe("dark");

    await user.click(screen.getByRole("button", { name: "Switch to light look" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem("krikbuzz.theme")).toBe("light");

    first.unmount();
    render(<App />);
    expect(screen.getByRole("button", { name: "Switch to dark look" })).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});
