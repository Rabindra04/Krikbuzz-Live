import { act } from "@testing-library/react";
import type { Ball, Scoreboard } from "../src/types";

export function makeBall(seq: number, overrides: Partial<Ball> = {}): Ball {
  return {
    type: "ball",
    matchId: "demo",
    seq,
    game: 1,
    innings: 1,
    over: Math.floor((seq - 1) / 6),
    ball: ((seq - 1) % 6) + 1,
    isLegal: true,
    battingTeam: "Mumbai Mavericks",
    bowlingTeam: "Chennai Chargers",
    striker: "R. Sharma",
    nonStriker: "S. Yadav",
    bowler: "D. Chahar",
    runsBat: 1,
    extras: 0,
    extraType: null,
    runs: 1,
    isWicket: false,
    wicketKind: null,
    dismissed: null,
    commentary: null,
    score: { runs: seq, wickets: 0, overs: `${Math.floor(seq / 6)}.${seq % 6}`, legalBalls: seq, runRate: 6 },
    createdAt: "2026-12-27T00:00:00.000Z",
    ...overrides,
  };
}

export function makeScoreboard(overrides: Partial<Scoreboard> = {}): Scoreboard {
  return {
    matchId: "demo",
    title: "Demo Match",
    status: "live",
    game: 1,
    innings: 1,
    battingTeam: "Mumbai Mavericks",
    bowlingTeam: "Chennai Chargers",
    runs: 12,
    wickets: 1,
    overs: "2.0",
    legalBalls: 12,
    oversPerInnings: 20,
    runRate: 6,
    target: null,
    requiredRuns: null,
    ballsRemaining: 108,
    requiredRunRate: null,
    inningsComplete: false,
    result: null,
    previousResult: null,
    firstInnings: null,
    striker: { name: "R. Sharma", runs: 7, balls: 8, fours: 1, sixes: 0 },
    nonStriker: { name: "S. Yadav", runs: 4, balls: 3, fours: 0, sixes: 0 },
    bowler: { name: "D. Chahar", overs: "1.0", runs: 6, wickets: 1 },
    thisOver: ["1", "0", "4", "W", "wd", "1"],
    lastSeq: 12,
    updatedAt: "2026-12-27T00:00:00.000Z",
    ...overrides,
  };
}

/** A stand-in for the browser's WebSocket that the test controls by hand. */
export class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static reset() {
    FakeWebSocket.instances = [];
  }
  static get latest(): FakeWebSocket {
    const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
    if (!ws) throw new Error("no WebSocket was opened");
    return ws;
  }

  readyState = 0;
  closedByClient = false;
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;

  constructor(public readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  /** `since` from the address this socket was opened with. */
  get since(): string | null {
    return new URL(this.url).searchParams.get("since");
  }

  close() {
    this.readyState = 3;
    this.closedByClient = true;
  }

  // What the server (or the network) does:
  accept() {
    this.readyState = 1;
    act(() => this.onopen?.({}));
  }
  send(data: unknown) {
    act(() => this.onmessage?.({ data: typeof data === "string" ? data : JSON.stringify(data) }));
  }
  drop(code = 1006) {
    this.readyState = 3;
    act(() => this.onclose?.({ code }));
  }
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
