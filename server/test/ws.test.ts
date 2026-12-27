import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createApp } from "../src/app.js";
import { runMigrations } from "../src/db/migrate.js";
import { closePool, query } from "../src/db/pool.js";
import { appendNextBall, type Ball } from "../src/feed/balls.js";
import { attachHub, type Hub } from "../src/ws/hub.js";

const run = Date.now().toString(36);
const lineup = (p: string) => Array.from({ length: 11 }, (_, i) => `${p}${i + 1}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let server: http.Server;
let hub: Hub;
let base: string;
let count = 0;

async function makeMatch(): Promise<string> {
  const id = `ws-test-${run}-${++count}`;
  await query(
    `INSERT INTO matches (id, title, team_a, team_b, overs_per_innings, status, lineup_a, lineup_b)
     VALUES ($1, 'Test', 'Alphas', 'Betas', 20, 'live', $2, $3)`,
    [id, JSON.stringify(lineup("A")), JSON.stringify(lineup("B"))],
  );
  return id;
}

async function play(id: string, n: number) {
  for (let i = 0; i < n; i++) await appendNextBall(id);
}

function connect(path: string) {
  const socket = new WebSocket(`${base}${path}`);
  const balls: Ball[] = [];
  const closed = new Promise<number>((resolve) => socket.on("close", resolve));
  socket.on("message", (data) => balls.push(JSON.parse(String(data)) as Ball));
  socket.on("error", () => {});
  const open = new Promise<void>((resolve) => socket.on("open", () => resolve()));
  const until = async (n: number) => {
    const end = Date.now() + 5000;
    while (balls.length < n && Date.now() < end) await sleep(10);
    await sleep(50); // time for any unwanted extra message to show up
    return balls.map((b) => b.seq);
  };
  return { socket, balls, open, closed, until };
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

beforeAll(async () => {
  await runMigrations();
  server = http.createServer(createApp());
  hub = attachHub(server);
  await new Promise<void>((r) => server.listen(0, r));
  base = `ws://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  hub.close();
  await new Promise((r) => server.close(r));
  await query("DELETE FROM matches WHERE id LIKE 'ws-test-%'");
  await closePool();
});

describe("WebSocket /ws", () => {
  it("sends every new ball to every fan of that match within 1 second", async () => {
    const [id, other] = [await makeMatch(), await makeMatch()];
    const fans = Array.from({ length: 50 }, () => connect(`/ws?matchId=${id}&since=0`));
    const elsewhere = connect(`/ws?matchId=${other}&since=0`);
    await Promise.all([...fans, elsewhere].map((f) => f.open));
    await sleep(200);

    const started = Date.now();
    const ball = await appendNextBall(id);
    while (fans.some((f) => f.balls.length < 1) && Date.now() - started < 2000) await sleep(5);
    expect(Date.now() - started).toBeLessThan(1000);
    for (const f of fans) expect(f.balls).toEqual([JSON.parse(JSON.stringify(ball))]);
    expect(fans[0]!.balls[0]!.type).toBe("ball");
    expect(elsewhere.balls).toEqual([]);
    for (const f of [...fans, elsewhere]) f.socket.close();
  });

  it("on reconnect sends every missed ball, in order, before the live ones", async () => {
    const id = await makeMatch();
    const first = connect(`/ws?matchId=${id}&since=0`);
    await first.open;
    await play(id, 5);
    expect(await first.until(5)).toEqual(range(1, 5));
    first.socket.close();
    await first.closed;

    await play(id, 7); // missed while offline
    const back = connect(`/ws?matchId=${id}&since=5`);
    await back.open;
    await play(id, 3);
    expect(await back.until(10)).toEqual(range(6, 15));
    back.socket.close();
  });

  it("has no gaps or repeats when balls are played while fans are joining", async () => {
    const id = await makeMatch();
    await play(id, 20);
    let playing = true;
    const bowler = (async () => {
      while (playing) await appendNextBall(id);
    })();
    const fans = [];
    for (let i = 0; i < 30; i++) {
      fans.push(connect(`/ws?matchId=${id}&since=10`));
      await sleep(5);
    }
    await sleep(100);
    playing = false;
    await bowler;
    const last = (await query<{ seq: number }>("SELECT max(seq)::int AS seq FROM balls WHERE match_id = $1", [id]))[0]!.seq;
    for (const f of fans) {
      expect(await f.until(last - 10)).toEqual(range(11, last));
      f.socket.close();
    }
  });

  it("keeps order when many balls are stored at the same moment", async () => {
    const id = await makeMatch();
    const fan = connect(`/ws?matchId=${id}&since=0`);
    await fan.open;
    await Promise.all(Array.from({ length: 30 }, () => appendNextBall(id)));
    expect(await fan.until(30)).toEqual(range(1, 30));
    fan.socket.close();
  });

  it("without since, sends live balls only", async () => {
    const id = await makeMatch();
    await play(id, 4);
    const fan = connect(`/ws?matchId=${id}`);
    await fan.open;
    await sleep(200);
    await play(id, 2);
    expect(await fan.until(2)).toEqual([5, 6]);
    fan.socket.close();
  });

  it("closes with a reason for an unknown match or a bad address", async () => {
    expect(await connect("/ws?matchId=nope").closed).toBe(4404);
    expect(await connect("/ws").closed).toBe(4400);
    expect(await connect("/ws?matchId=demo&since=abc").closed).toBe(4400);
    expect(await connect("/elsewhere").closed).toBe(1006);
  });
});
