import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveSocket, type ConnectionStatus } from "../src/live/socket";
import type { Ball } from "../src/types";
import { FakeWebSocket, makeBall } from "./helpers";

function setup(staleMs = 0) {
  const balls: Ball[] = [];
  const statuses: ConnectionStatus[] = [];
  let lastSeq = 0;
  const socket = new LiveSocket({
    url: (since) => `ws://test/ws?matchId=demo&since=${since}`,
    getSince: () => lastSeq,
    onBall: (ball) => {
      balls.push(ball);
      lastSeq = ball.seq;
    },
    onStatus: (s) => statuses.push(s),
    WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket,
    minDelayMs: 500,
    maxDelayMs: 4000,
    staleMs,
    random: () => 1, // no randomness: waits are exactly 500, 1000, 2000, 4000 ms
  });
  return { socket, balls, statuses, setLastSeq: (n: number) => (lastSeq = n) };
}

describe("LiveSocket", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.reset();
  });
  afterEach(() => vi.useRealTimers());

  it("connects with the last seq and passes balls on", () => {
    const t = setup();
    t.setLastSeq(40);
    t.socket.start();
    expect(FakeWebSocket.latest.since).toBe("40");
    FakeWebSocket.latest.accept();
    FakeWebSocket.latest.send(makeBall(41));
    expect(t.balls.map((b) => b.seq)).toEqual([41]);
    expect(t.statuses).toEqual(["connecting", "live"]);
  });

  it("reconnects after a drop, asking for everything after the last ball it got", () => {
    const t = setup();
    t.socket.start();
    FakeWebSocket.latest.accept();
    FakeWebSocket.latest.send(makeBall(1));
    FakeWebSocket.latest.send(makeBall(2));

    FakeWebSocket.latest.drop();
    expect(t.statuses.at(-1)).toBe("reconnecting");
    expect(FakeWebSocket.instances).toHaveLength(1);

    vi.advanceTimersByTime(500);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(FakeWebSocket.latest.since).toBe("2");

    FakeWebSocket.latest.accept();
    FakeWebSocket.latest.send(makeBall(3));
    expect(t.balls.map((b) => b.seq)).toEqual([1, 2, 3]);
    expect(t.statuses.at(-1)).toBe("live");
  });

  it("waits longer after each failed try, up to the maximum", () => {
    const t = setup();
    t.socket.start();
    const waits = [500, 1000, 2000, 4000, 4000];
    waits.forEach((wait, i) => {
      FakeWebSocket.latest.drop();
      vi.advanceTimersByTime(wait - 1);
      expect(FakeWebSocket.instances).toHaveLength(i + 1);
      vi.advanceTimersByTime(1);
      expect(FakeWebSocket.instances).toHaveLength(i + 2);
    });
  });

  it("does not try again when the server says the match does not exist", () => {
    const t = setup();
    t.socket.start();
    FakeWebSocket.latest.drop(4404);
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(t.statuses.at(-1)).toBe("failed");
  });

  it("ignores messages that are not balls", () => {
    const t = setup();
    t.socket.start();
    FakeWebSocket.latest.accept();
    FakeWebSocket.latest.send("not json");
    FakeWebSocket.latest.send({ type: "chat", text: "hi" });
    FakeWebSocket.latest.send({ type: "ball", seq: "7" });
    expect(t.balls).toEqual([]);
  });

  it("reconnects when the line goes silent", () => {
    const t = setup(20_000);
    t.socket.start();
    FakeWebSocket.latest.accept();
    FakeWebSocket.latest.send(makeBall(1));
    vi.advanceTimersByTime(19_999);
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(FakeWebSocket.instances[0]!.closedByClient).toBe(true);
    expect(FakeWebSocket.latest.since).toBe("1");
  });

  it("reconnectNow skips the wait, and does nothing while the line is open", () => {
    const t = setup();
    t.socket.start();
    FakeWebSocket.latest.accept();
    t.socket.reconnectNow();
    expect(FakeWebSocket.instances).toHaveLength(1);

    FakeWebSocket.latest.drop();
    t.socket.reconnectNow();
    expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(60_000); // the cancelled timer must not open a third one
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("stays closed after stop()", () => {
    const t = setup();
    t.socket.start();
    FakeWebSocket.latest.drop();
    t.socket.stop();
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});
