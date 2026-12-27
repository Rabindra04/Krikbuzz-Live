import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/password.js";
import { createUser } from "../src/auth/users.js";
import { runMigrations } from "../src/db/migrate.js";
import { closePool, query } from "../src/db/pool.js";
import { appendNextBall, ballsSince, type Ball } from "../src/feed/balls.js";
import { formatOvers, runRate, seededRng } from "../src/feed/cricket.js";
import { Simulator } from "../src/feed/simulator.js";

const app = createApp();
const run = Date.now().toString(36);
const DOMAIN = "@feed-test.krikbuzz.invalid";
const OVERS = 2; // short games, so the tests see many innings and games

const lineup = (p: string) => Array.from({ length: 11 }, (_, i) => `${p}${i + 1}`);

async function makeMatch(name: string, withLineups = true): Promise<string> {
  const id = `feed-test-${name}-${run}`;
  await query(
    `INSERT INTO matches (id, title, team_a, team_b, overs_per_innings, status, lineup_a, lineup_b)
     VALUES ($1, 'Test', 'Alphas', 'Betas', $2, 'live', $3, $4)`,
    [
      id,
      OVERS,
      withLineups ? JSON.stringify(lineup("A")) : null,
      withLineups ? JSON.stringify(lineup("B")) : null,
    ],
  );
  return id;
}

async function cleanup() {
  await query("DELETE FROM matches WHERE id LIKE 'feed-test-%'");
  await query("DELETE FROM users WHERE email LIKE $1", [`%${DOMAIN}`]);
}

async function tokenFor(role: "fan" | "admin"): Promise<string> {
  const email = `${role}-${run}${DOMAIN}`;
  await createUser({ email, passwordHash: await hashPassword("secret123"), name: role, role });
  const res = await request(app).post("/api/auth/login").send({ email, password: "secret123" });
  return res.body.token as string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  await runMigrations();
  await cleanup();
});

afterAll(async () => {
  await cleanup();
  await closePool();
});

describe("the stored feed", () => {
  let matchId: string;
  let balls: Ball[];

  beforeAll(async () => {
    matchId = await makeMatch("long");
    const rng = seededRng(2026);
    // keepGames is huge here so nothing is removed and we can check every ball.
    for (let i = 0; i < 400; i++) await appendNextBall(matchId, { rng, keepGames: 1000 });
    balls = await ballsSince(matchId, 0);
  });

  it("gives every delivery the next sequence number: 1, 2, 3 ... with no gaps", () => {
    expect(balls).toHaveLength(400);
    balls.forEach((b, i) => {
      expect(b.type).toBe("ball");
      expect(b.seq).toBe(i + 1);
    });
  });

  it("keeps the score correct to the ball: runs, wickets, overs from legal balls, run rate", () => {
    let key = "";
    let runs = 0;
    let wickets = 0;
    let legal = 0;
    for (const b of balls) {
      const k = `${b.game}/${b.innings}`;
      if (k !== key) [key, runs, wickets, legal] = [k, 0, 0, 0];
      runs += b.runsBat + b.extras;
      wickets += b.isWicket ? 1 : 0;
      legal += b.isLegal ? 1 : 0;
      expect(b.runs).toBe(b.runsBat + b.extras);
      expect(b.score, `seq ${b.seq}`).toEqual({
        runs,
        wickets,
        legalBalls: legal,
        overs: formatOvers(legal),
        runRate: runRate(runs, legal),
      });
      expect(b.isLegal).toBe(b.extraType !== "wide" && b.extraType !== "no_ball");
    }
    // The match really did include balls that do not count towards the over.
    expect(balls.some((b) => !b.isLegal)).toBe(true);
    expect(balls.some((b) => b.isWicket)).toBe(true);
  });

  it("numbers overs and balls from legal balls: six legal balls per over", () => {
    let key = "";
    let legalBefore = 0;
    for (const b of balls) {
      const k = `${b.game}/${b.innings}`;
      if (k !== key) [key, legalBefore] = [k, 0];
      expect(b.over, `seq ${b.seq}`).toBe(Math.floor(legalBefore / 6));
      expect(b.ball, `seq ${b.seq}`).toBe((legalBefore % 6) + 1);
      if (b.isLegal) legalBefore += 1;
    }
  });

  it("ends every innings by the rules and loops into a new game forever", () => {
    const groups = new Map<string, Ball[]>();
    for (const b of balls) {
      const k = `${b.game}/${b.innings}`;
      groups.set(k, [...(groups.get(k) ?? []), b]);
    }
    const keys = [...groups.keys()];
    expect(keys.length).toBeGreaterThan(6); // several games were played
    expect(keys[0]).toBe("1/1");
    expect(keys[1]).toBe("1/2");
    expect(keys[2]).toBe("2/1");

    keys.forEach((k, index) => {
      const [game, innings] = k.split("/").map(Number) as [number, number];
      const list = groups.get(k)!;
      const end = list[list.length - 1]!.score;
      // Team A bats first in odd games, team B in even games; innings 2 is the other side.
      const aBats = (game % 2 === 1) === (innings === 1);
      expect(list.every((b) => b.battingTeam === (aBats ? "Alphas" : "Betas"))).toBe(true);
      expect(list.every((b) => b.bowlingTeam === (aBats ? "Betas" : "Alphas"))).toBe(true);

      expect(end.legalBalls).toBeLessThanOrEqual(OVERS * 6);
      expect(end.wickets).toBeLessThanOrEqual(10);
      if (index === keys.length - 1) return; // the innings still being played
      const target = innings === 2 ? groups.get(`${game}/1`)!.at(-1)!.score.runs + 1 : null;
      const finished =
        end.legalBalls === OVERS * 6 || end.wickets === 10 || (target !== null && end.runs >= target);
      expect(finished, `innings ${k} ended early`).toBe(true);
      // ...and not one ball too late: before its last ball the innings was still open.
      const before = list.at(-2)?.score;
      if (before) {
        expect(before.legalBalls).toBeLessThan(OVERS * 6);
        expect(before.wickets).toBeLessThan(10);
        if (target !== null) expect(before.runs).toBeLessThan(target);
      }
    });
  });

  it("never has a batter at both ends, and no bowler bowls two overs in a row", () => {
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i]!;
      expect(b.striker).not.toBe(b.nonStriker);
      const prev = balls[i - 1];
      if (prev && prev.game === b.game && prev.innings === b.innings) {
        if (prev.over === b.over) expect(b.bowler).toBe(prev.bowler);
        else expect(b.bowler).not.toBe(prev.bowler);
        // A batter who is out does not bat again in that innings.
        if (prev.isWicket) expect([b.striker, b.nonStriker]).not.toContain(prev.dismissed);
      }
    }
  });

  it("GET /balls?since=<seq> returns every ball after seq, in order", async () => {
    const all = await request(app).get(`/api/matches/${matchId}/balls`);
    expect(all.status).toBe(200);
    expect(all.body.balls).toHaveLength(400);

    const some = await request(app).get(`/api/matches/${matchId}/balls?since=390`);
    expect(some.body.balls.map((b: Ball) => b.seq)).toEqual([391, 392, 393, 394, 395, 396, 397, 398, 399, 400]);
    expect(some.body.balls[0]).toEqual(JSON.parse(JSON.stringify(balls[390])));

    const zero = await request(app).get(`/api/matches/${matchId}/balls?since=0`);
    expect(zero.body.balls).toHaveLength(400);

    const none = await request(app).get(`/api/matches/${matchId}/balls?since=400`);
    expect(none.body).toEqual({ balls: [] });
  });

  it("refuses a bad since (400) and an unknown match (404)", async () => {
    for (const bad of ["abc", "-1", "1.5", "", "1&since=2"]) {
      const res = await request(app).get(`/api/matches/${matchId}/balls?since=${bad}`);
      expect(res.status, bad).toBe(400);
    }
    expect((await request(app).get("/api/matches/nope/balls?since=0")).status).toBe(404);
    expect((await request(app).get("/api/matches/nope/scoreboard")).status).toBe(404);
  });

  it("GET /scoreboard matches the last ball exactly", async () => {
    const last = balls.at(-1)!;
    const res = await request(app).get(`/api/matches/${matchId}/scoreboard`);
    expect(res.status).toBe(200);
    const sb = res.body.scoreboard;
    expect(sb).toMatchObject({
      matchId,
      game: last.game,
      innings: last.innings,
      battingTeam: last.battingTeam,
      runs: last.score.runs,
      wickets: last.score.wickets,
      overs: last.score.overs,
      legalBalls: last.score.legalBalls,
      runRate: last.score.runRate,
      lastSeq: 400,
    });
    // Individual scores add up to the team score (extras make up the difference).
    const innings = balls.filter((b) => b.game === last.game && b.innings === last.innings);
    const strikerRuns = innings
      .filter((b) => b.striker === sb.striker.name)
      .reduce((n, b) => n + b.runsBat, 0);
    expect(sb.striker.runs).toBe(strikerRuns);
    expect(sb.striker.name).not.toBe(sb.nonStriker.name);
    expect(sb.thisOver.length).toBeGreaterThan(0);
    if (last.innings === 2) {
      const first = balls.filter((b) => b.game === last.game && b.innings === 1).at(-1)!;
      expect(sb.target).toBe(first.score.runs + 1);
      expect(sb.requiredRuns).toBe(Math.max(0, sb.target - sb.runs));
      expect(sb.firstInnings).toMatchObject({ runs: first.score.runs, overs: first.score.overs });
    } else {
      expect(sb.target).toBeNull();
    }
    expect(typeof sb.previousResult).toBe("string");
  });
});

describe("an empty match", () => {
  it("has an empty feed and a 0/0 scoreboard", async () => {
    const id = await makeMatch("empty");
    expect((await request(app).get(`/api/matches/${id}/balls`)).body).toEqual({ balls: [] });
    const sb = (await request(app).get(`/api/matches/${id}/scoreboard`)).body.scoreboard;
    expect(sb).toMatchObject({
      runs: 0,
      wickets: 0,
      overs: "0.0",
      runRate: 0,
      lastSeq: 0,
      game: 1,
      innings: 1,
      battingTeam: "Alphas",
      thisOver: [],
      inningsComplete: false,
    });
    expect(sb.striker).toMatchObject({ name: "A1", runs: 0, balls: 0 });
  });
});

describe("many balls at the same moment", () => {
  it("still get unique sequence numbers in a row, with a correct score", async () => {
    const id = await makeMatch("race");
    const made = await Promise.all(Array.from({ length: 30 }, () => appendNextBall(id)));
    const seqs = made.map((b) => b!.seq).sort((a, b) => a - b);
    expect(seqs).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));

    const stored = await ballsSince(id, 0);
    let key = "";
    let runs = 0;
    for (const b of stored) {
      const k = `${b.game}/${b.innings}`;
      if (k !== key) [key, runs] = [k, 0];
      runs += b.runs;
      expect(b.score.runs).toBe(runs);
    }
  });

  it("a second server skips its turn when a ball was just bowled", async () => {
    const id = await makeMatch("gap");
    expect(await appendNextBall(id, { minGapMs: 500 })).not.toBeNull(); // first ball: always
    expect(await appendNextBall(id, { minGapMs: 500 })).toBeNull();
    await sleep(550);
    expect((await appendNextBall(id, { minGapMs: 500 }))!.seq).toBe(2);
  });
});

describe("old games of a looping match", () => {
  it("are removed, while seq keeps increasing", async () => {
    const id = await makeMatch("prune");
    const rng = seededRng(5);
    let last: Ball | null = null;
    for (let i = 0; i < 300; i++) last = await appendNextBall(id, { rng, keepGames: 2 });
    expect(last!.seq).toBe(300);
    const stored = await ballsSince(id, 0);
    const games = [...new Set(stored.map((b) => b.game))];
    expect(last!.game).toBeGreaterThan(3);
    expect(games).toEqual([last!.game - 1, last!.game]); // only the latest two games remain
    expect(stored.at(-1)!.seq).toBe(300);
    const seqs = stored.map((b) => b.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
  });
});

describe("the simulator", () => {
  it("plays ball after ball by itself, and stops when told to", async () => {
    const id = await makeMatch("auto");
    const sim = new Simulator(id, 100);
    sim.start();
    await sleep(650);
    sim.stop();
    await sleep(150);
    const played = await ballsSince(id, 0);
    expect(played.length).toBeGreaterThanOrEqual(4);
    expect(played.length).toBeLessThanOrEqual(8);
    // No two balls closer together than the simulator allows.
    for (let i = 1; i < played.length; i++) {
      const gap = Date.parse(played[i]!.createdAt) - Date.parse(played[i - 1]!.createdAt);
      expect(gap).toBeGreaterThanOrEqual(75);
    }
    await sleep(300);
    expect(await ballsSince(id, 0)).toHaveLength(played.length);
  });

  it("two simulators on one match share it instead of doubling the balls", async () => {
    const id = await makeMatch("two");
    const a = new Simulator(id, 200);
    const b = new Simulator(id, 200);
    a.start();
    await sleep(100);
    b.start();
    await sleep(1000);
    a.stop();
    b.stop();
    await sleep(150);
    const played = await ballsSince(id, 0);
    expect(played.map((x) => x.seq)).toEqual(played.map((_, i) => i + 1));
    expect(played.length).toBeGreaterThanOrEqual(4);
    expect(played.length).toBeLessThanOrEqual(8); // one server alone would play about 6
  });
});

describe("POST /api/matches/:id/simulate is admin only", () => {
  let fan: string;
  let admin: string;
  let id: string;

  beforeAll(async () => {
    [fan, admin] = [await tokenFor("fan"), await tokenFor("admin")];
    id = await makeMatch("admin");
  });

  it("401 without a login, 403 for a fan, and no ball is played", async () => {
    expect((await request(app).post(`/api/matches/${id}/simulate`)).status).toBe(401);
    const res = await request(app)
      .post(`/api/matches/${id}/simulate`)
      .set("Authorization", `Bearer ${fan}`)
      .send({ balls: 3 });
    expect(res.status).toBe(403);
    expect(await ballsSince(id, 0)).toHaveLength(0);
  });

  it("plays one ball for an admin, or as many as asked", async () => {
    const one = await request(app)
      .post(`/api/matches/${id}/simulate`)
      .set("Authorization", `Bearer ${admin}`);
    expect(one.status).toBe(200);
    expect(one.body.balls.map((b: Ball) => b.seq)).toEqual([1]);

    const five = await request(app)
      .post(`/api/matches/${id}/simulate`)
      .set("Authorization", `Bearer ${admin}`)
      .send({ balls: 5 });
    expect(five.body.balls.map((b: Ball) => b.seq)).toEqual([2, 3, 4, 5, 6]);
    expect(await ballsSince(id, 0)).toHaveLength(6);
  });

  it("refuses a bad count (400), an unknown match (404) and a match without line-ups (409)", async () => {
    const auth = { Authorization: `Bearer ${admin}` };
    for (const balls of [0, 121, 1.5, "3", -1]) {
      const res = await request(app).post(`/api/matches/${id}/simulate`).set(auth).send({ balls });
      expect(res.status, String(balls)).toBe(400);
    }
    expect((await request(app).post("/api/matches/nope/simulate").set(auth)).status).toBe(404);
    const bare = await makeMatch("bare", false);
    expect((await request(app).post(`/api/matches/${bare}/simulate`).set(auth)).status).toBe(409);
    expect(await ballsSince(id, 0)).toHaveLength(6);
  });
});

describe("the demo match", () => {
  it("has line-ups of 11 players per team, so the simulator can play it", async () => {
    const rows = await query<{ lineup_a: string[]; lineup_b: string[] }>(
      "SELECT lineup_a, lineup_b FROM matches WHERE id = 'demo'",
    );
    expect(rows[0]!.lineup_a).toHaveLength(11);
    expect(rows[0]!.lineup_b).toHaveLength(11);
    expect(new Set([...rows[0]!.lineup_a, ...rows[0]!.lineup_b]).size).toBe(22);
  });
});
