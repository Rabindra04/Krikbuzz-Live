import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { runMigrations } from "../src/db/migrate.js";
import { closePool, query } from "../src/db/pool.js";

const app = createApp();

beforeAll(async () => {
  await runMigrations();
});

afterAll(async () => {
  await closePool();
});

describe("GET /api/health", () => {
  it('returns exactly { status: "ok" }', async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });
});

describe("GET /api/matches", () => {
  it("lists the always-live demo match with id demo", async () => {
    const res = await request(app).get("/api/matches");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.matches)).toBe(true);
    const demo = res.body.matches.find((m: { id: string }) => m.id === "demo");
    expect(demo).toMatchObject({ id: "demo", status: "live", isDemo: true });
  });

  it("returns one match by id and 404 for an unknown id", async () => {
    const ok = await request(app).get("/api/matches/demo");
    expect(ok.status).toBe(200);
    expect(ok.body.match.id).toBe("demo");

    const missing = await request(app).get("/api/matches/nope");
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: "Match not found" });
  });
});

describe("API basics", () => {
  it("answers unknown addresses with a JSON 404", async () => {
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Not found" });
  });

  it("answers broken JSON with 400, not a crash", async () => {
    const res = await request(app)
      .post("/api/matches")
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
  });
});

describe("migrations", () => {
  it("are safe to run again and keep a single sequence per match", async () => {
    expect(await runMigrations()).toEqual([]);
    // A throwaway match, so the real demo match is never touched by the tests.
    const id = `foundation-test-${Date.now().toString(36)}`;
    await query("INSERT INTO matches (id, title, team_a, team_b) VALUES ($1, 'T', 'A', 'B')", [id]);
    try {
      const insert = `INSERT INTO balls (match_id, seq, innings, over_no, ball_no, is_legal,
          batting_team, striker, non_striker, bowler)
        VALUES ($1, 1, 1, 0, 1, true, 'T', 'A', 'B', 'C')`;
      await query(insert, [id]);
      await expect(query(insert, [id])).rejects.toThrow(/duplicate key/);
    } finally {
      await query("DELETE FROM matches WHERE id = $1", [id]);
    }
  });
});
