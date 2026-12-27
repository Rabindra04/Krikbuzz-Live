import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import type { Prediction, Standing } from "../src/types";
import { FakeWebSocket, jsonResponse, makeBall, makeScoreboard } from "./helpers";

const server = {
  next: { game: 1, innings: 1, over: 2 },
  predictions: [] as Prediction[],
  standings: [] as Standing[],
  reject: null as { error: string; code: string } | null,
  posted: [] as unknown[],
};

beforeEach(() => {
  server.next = { game: 1, innings: 1, over: 2 };
  server.predictions = [];
  server.standings = [];
  server.reject = null;
  server.posted = [];
  window.localStorage.clear();
  FakeWebSocket.reset();
  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const { pathname } = new URL(input, "http://localhost");
    const user = { id: "u1", email: "me@example.com", name: "Rabi", role: "fan", createdAt: "" };
    if (pathname.endsWith("/scoreboard")) return jsonResponse({ scoreboard: makeScoreboard() });
    if (pathname.endsWith("/balls")) return jsonResponse({ balls: [makeBall(12)] });
    if (pathname === "/api/auth/me") return jsonResponse({ user });
    if (pathname.endsWith("/leaderboard")) return jsonResponse({ leaderboard: server.standings, me: null });
    if (pathname.endsWith("/predictions")) {
      if (init?.method !== "POST") return jsonResponse({ next: server.next, predictions: server.predictions });
      const body = JSON.parse(String(init.body));
      server.posted.push(body);
      if (server.reject) return jsonResponse(server.reject, 409);
      const prediction: Prediction = {
        ...server.next, ...body, id: "p1", matchId: "demo", status: "open", runs: null, points: null,
      };
      server.predictions = [prediction];
      return jsonResponse({ prediction }, 201);
    }
    return jsonResponse({ error: "Not found" }, 404);
  });
});

const card = () => screen.getByRole("region", { name: "Predict the next over" });
const logIn = () => window.localStorage.setItem("krikbuzz.token", "tok");

describe("predictions", () => {
  it("asks a visitor to log in", async () => {
    render(<App />);
    await screen.findByRole("region", { name: "Scoreboard" });
    await userEvent.click(within(card()).getByRole("button", { name: "Log in to predict" }));
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
  });

  it("sends one pick for the next over and locks the buttons", async () => {
    logIn();
    render(<App />);
    await screen.findByRole("heading", { name: "Predict over 3" });
    await userEvent.click(within(card()).getByRole("button", { name: "6-10" }));
    expect(server.posted).toEqual([{ innings: 1, over: 2, bucket: "6-10" }]);
    expect(within(card()).getByText("Locked in: 6-10 runs.")).toBeInTheDocument();
    for (const name of ["0-5", "6-10", "11+"]) {
      expect(within(card()).getByRole("button", { name })).toBeDisabled();
    }
  });

  it("says why when the server refuses", async () => {
    logIn();
    server.reject = { error: "This over has already started, predictions are locked", code: "over_locked" };
    render(<App />);
    await screen.findByRole("heading", { name: "Predict over 3" });
    await userEvent.click(within(card()).getByRole("button", { name: "11+" }));
    expect(within(card()).getByText(/already started/)).toBeInTheDocument();
  });

  it("opens the next over and shows the points when an over ends", async () => {
    logIn();
    render(<App />);
    await screen.findByRole("heading", { name: "Predict over 3" });
    act(() => FakeWebSocket.latest.accept());

    server.next = { game: 1, innings: 1, over: 3 };
    server.predictions = [
      { id: "p0", matchId: "demo", game: 1, innings: 1, over: 2, bucket: "6-10", status: "scored", runs: 9, points: 10 },
    ];
    server.standings = [{ rank: 1, userId: "u1", name: "Rabi", points: 10, exact: 1, played: 1 }];
    await act(async () => FakeWebSocket.latest.send(makeBall(13)));

    await screen.findByRole("heading", { name: "Predict over 4" });
    expect(within(card()).getByText("9 runs · +10")).toBeInTheDocument();
    const board = screen.getByRole("region", { name: "Leaderboard" });
    await waitFor(() => expect(within(board).getByText("10 pts")).toBeInTheDocument());
  });
});
