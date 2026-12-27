import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { runMigrations } from "../src/db/migrate.js";
import { closePool, query } from "../src/db/pool.js";
import { appendNextBall } from "../src/feed/balls.js";
import { summariseInnings } from "../src/summary/summary.js";

beforeAll(async () => void (await runMigrations()));
afterAll(closePool);

describe("innings summary", () => {
  it("stores 3 highlights and rejects made-up figures", async () => {
    const ball = (await appendNextBall("demo"))!;
    await query("DELETE FROM innings_summaries WHERE match_id = 'demo'");
    const bad = async () => JSON.stringify({ summary: "98765 runs!", highlights: ["a", "b", "c"] });
    await summariseInnings("demo", ball.game, ball.innings, bad, true);
    const res = await request(createApp()).get("/api/matches/demo/summaries");
    expect(res.body.summaries[0].highlights).toHaveLength(3);
    expect(res.body.summaries[0].summary).not.toContain("98765");
    // Leave nothing behind: this innings is not really over.
    await query("DELETE FROM innings_summaries WHERE match_id = 'demo'");
  });
});
