import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/password.js";
import { signToken } from "../src/auth/token.js";
import { createUser } from "../src/auth/users.js";
import { runMigrations } from "../src/db/migrate.js";
import { closePool, query } from "../src/db/pool.js";
import { appendNextBall, ballsSince, type Ball } from "../src/feed/balls.js";
import { seededRng } from "../src/feed/cricket.js";
import { bucketFor, pointsFor, type Bucket } from "../src/predict/rules.js";

const app = createApp();
const run = Date.now().toString(36);
const DOMAIN = "@predict-test.krikbuzz.invalid";
const rng = seededRng(99);
let count = 0;

async function makeMatch(overs = 2): Promise<string> {
  const id = `predict-test-${run}-${++count}`;
  const lineup = (p: string) => JSON.stringify(Array.from({ length: 11 }, (_, i) => `${p}${i + 1}`));
  await query(
    `INSERT INTO matches (id, title, team_a, team_b, overs_per_innings, status, lineup_a, lineup_b)
     VALUES ($1, 'Test', 'Alphas', 'Betas', $2, 'live', $3, $4)`,
    [id, overs, lineup("A"), lineup("B")],
  );
  return id;
}

async function makeFan(name: string) {
  const user = await createUser({
    email: `${name}-${run}${DOMAIN}`,
    passwordHash: await hashPassword("secret123"),
    name,
  });
  return { id: user!.id, auth: { Authorization: `Bearer ${signToken(user!.id)}` } };
}
type Fan = Awaited<ReturnType<typeof makeFan>>;

const predict = (match: string, fan: Fan, innings: number, over: number, bucket: string) =>
  request(app).post(`/api/matches/${match}/predictions`).set(fan.auth).send({ innings, over, bucket });
const mine = async (match: string, fan: Fan) =>
  (await request(app).get(`/api/matches/${match}/predictions`).set(fan.auth)).body;
const play = async (match: string) => (await appendNextBall(match, { rng, keepGames: 100 }))!;

/** Plays balls until one matches, and returns it. */
async function playUntil(match: string, done: (b: Ball) => boolean): Promise<Ball> {
  for (let i = 0; i < 500; i++) {
    const ball = await play(match);
    if (done(ball)) return ball;
  }
  throw new Error("never happened");
}
const completes = (innings: number, over: number) => (b: Ball) =>
  b.innings === innings && b.over === over && b.isLegal && b.score.legalBalls % 6 === 0;

let asha: Fan;
let ben: Fan;
let cara: Fan;

beforeAll(async () => {
  await runMigrations();
  [asha, ben, cara] = [await makeFan("Asha"), await makeFan("Ben"), await makeFan("Cara")];
});

afterAll(async () => {
  await query("DELETE FROM matches WHERE id LIKE 'predict-test-%'");
  await query("DELETE FROM users WHERE email LIKE $1", [`%${DOMAIN}`]);
  await closePool();
});

describe("points", () => {
  it("are 10 for the right bucket, 3 for the next one, else 0", () => {
    expect([0, 5, 6, 10, 11, 36].map(bucketFor)).toEqual(["0-5", "0-5", "6-10", "6-10", "11+", "11+"]);
    const table: [Bucket, number, number][] = [
      ["0-5", 3, 10], ["0-5", 8, 3], ["0-5", 14, 0],
      ["6-10", 3, 3], ["6-10", 8, 10], ["6-10", 14, 3],
      ["11+", 3, 0], ["11+", 8, 3], ["11+", 14, 10],
    ];
    for (const [pick, runs, points] of table) expect(pointsFor(pick, runs), `${pick}/${runs}`).toBe(points);
  });
});

describe("POST /api/matches/:id/predictions", () => {
  it("needs a login, good input and a real match", async () => {
    const id = await makeMatch();
    const body = { innings: 1, over: 0, bucket: "6-10" };
    expect((await request(app).post(`/api/matches/${id}/predictions`).send(body)).status).toBe(401);
    for (const bad of [{ ...body, bucket: "7" }, { ...body, innings: 3 }, { ...body, over: -1 }, { ...body, over: 2 }, {}]) {
      const res = await request(app).post(`/api/matches/${id}/predictions`).set(asha.auth).send(bad);
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }
    expect((await predict("nope", asha, 1, 0, "6-10")).status).toBe(404);
  });

  it("takes one prediction per fan per over, even when sent many times at once", async () => {
    const id = await makeMatch();
    const results = await Promise.all(Array.from({ length: 6 }, () => predict(id, asha, 1, 0, "6-10")));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
    expect(results.find((r) => r.status === 409)!.body.code).toBe("already_predicted");
    expect((await predict(id, ben, 1, 0, "0-5")).status).toBe(201);
  });

  it("locks the over when its first delivery is bowled, and only opens the next one", async () => {
    const id = await makeMatch(5);
    await play(id); // over 0 has started
    const late = await predict(id, asha, 1, 0, "6-10");
    expect([late.status, late.body.code]).toEqual([409, "over_locked"]);
    const early = await predict(id, asha, 1, 2, "6-10");
    expect([early.status, early.body.code]).toEqual([409, "not_open"]);
    expect((await predict(id, asha, 1, 1, "6-10")).status).toBe(201);
  });
});

describe("scoring", () => {
  it("happens with the over's last ball, using every run of that over", async () => {
    const id = await makeMatch(5);
    await predict(id, asha, 1, 0, "0-5");
    await predict(id, ben, 1, 0, "6-10");
    await predict(id, cara, 1, 0, "11+");
    await playUntil(id, (b) => b.score.legalBalls === 5);
    expect((await mine(id, asha)).predictions[0]).toMatchObject({ status: "open", points: null });

    await playUntil(id, completes(1, 0));
    const runs = (await ballsSince(id, 0)).reduce((n, b) => n + b.runs, 0);
    for (const [fan, pick] of [[asha, "0-5"], [ben, "6-10"], [cara, "11+"]] as const) {
      expect((await mine(id, fan)).predictions[0]).toMatchObject({ status: "scored", runs, points: pointsFor(pick, runs) });
    }
  });

  it("carries on across innings and games, where over numbers repeat", async () => {
    const id = await makeMatch(2);
    await playUntil(id, (b) => b.innings === 1 && b.over === 1); // last over of innings 1
    expect((await mine(id, asha)).next).toEqual({ game: 1, innings: 2, over: 0 });
    expect((await predict(id, asha, 2, 0, "6-10")).status).toBe(201);

    await playUntil(id, (b) => b.innings === 2 && b.over === 1);
    const next = (await mine(id, asha)).next;
    expect(next).toEqual({ game: 2, innings: 1, over: 0 });
    expect((await predict(id, asha, 1, 0, "0-5")).status).toBe(201);
    await playUntil(id, (b) => b.game === 2 && b.innings === 2 && b.over === 0);
    expect((await predict(id, asha, 2, 1, "0-5")).status).toBe(201);

    const all = (await mine(id, asha)).predictions;
    expect(all.map((p: { game: number; innings: number; over: number }) => [p.game, p.innings, p.over])).toEqual([
      [2, 2, 1], [2, 1, 0], [1, 2, 0],
    ]);
  });

  it("closes a prediction without points when the innings ends before that over", async () => {
    const id = await makeMatch(20);
    // Put the match one run short of winning a chase, in the middle of over 0.
    const insert = `INSERT INTO balls (match_id, seq, game, innings, over_no, ball_no, is_legal, batting_team,
        bowling_team, striker, non_striker, bowler, runs_bat, score_runs, score_wickets, score_legal_balls)
      VALUES ($1, $2, 1, $3, 0, 1, true, $4, $5, 'B1', 'B2', 'A11', $6, $6, 0, 1)`;
    await query(insert, [id, 1, 1, "Alphas", "Betas", 0]);
    await query(insert, [id, 2, 2, "Betas", "Alphas", 0]);
    expect((await predict(id, asha, 2, 1, "11+")).status).toBe(201);
    await playUntil(id, (b) => b.score.runs >= 1); // target is 1: the chase is won in over 0
    expect((await mine(id, asha)).predictions[0]).toMatchObject({ over: 1, status: "void", points: null });
  });
});

describe("GET /api/matches/:id/leaderboard", () => {
  it("ranks fans by total points and never shows email addresses", async () => {
    const id = await makeMatch(5);
    const empty = await request(app).get(`/api/matches/${id}/leaderboard`);
    expect(empty.body).toEqual({ leaderboard: [], me: null });

    const row = (fan: Fan, over: number, points: number | null) =>
      query(
        `INSERT INTO predictions (match_id, user_id, innings, over_no, bucket, points, scored_at)
         VALUES ($1, $2, 1, $3, '0-5', $4, now())`,
        [id, fan.id, over, points],
      );
    await row(asha, 0, 10);
    await row(asha, 1, 3);
    await row(ben, 0, 10);
    await row(ben, 1, 10);
    await row(cara, 0, 3);
    await row(cara, 1, 10);

    const res = await request(app).get(`/api/matches/${id}/leaderboard`).set(cara.auth);
    expect(res.status).toBe(200);
    expect(res.body.leaderboard.map((s: { name: string; points: number; rank: number }) => [s.rank, s.name, s.points])).toEqual([
      [1, "Ben", 20], [2, "Asha", 13], [2, "Cara", 13],
    ]);
    expect(res.body.me).toMatchObject({ name: "Cara", rank: 2, exact: 1, played: 2 });
    expect(JSON.stringify(res.body)).not.toContain("@");
    expect((await request(app).get("/api/matches/nope/leaderboard")).status).toBe(404);
  });
});
