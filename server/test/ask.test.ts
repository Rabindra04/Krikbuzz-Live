import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { answerQuestion, matchFacts, REFUSAL } from "../src/ask/ask.js";
import { runMigrations } from "../src/db/migrate.js";
import { closePool } from "../src/db/pool.js";
import { appendNextBall } from "../src/feed/balls.js";

beforeAll(async () => {
  await runMigrations();
  await appendNextBall("demo");
});
afterAll(closePool);

const says = (reply: object) => async () => JSON.stringify(reply);

describe("ask the match", () => {
  it("needs a login", async () => {
    const res = await request(createApp()).post("/api/matches/demo/ask").send({ question: "score?" });
    expect(res.status).toBe(401);
  });

  it("passes on an answer built from stored figures", async () => {
    const { runs } = (await matchFacts("demo")).current;
    const answer = `The score is ${runs} runs.`;
    expect(await answerQuestion("demo", "score?", says({ answerable: true, answer }))).toBe(answer);
  });

  it("refuses made-up numbers and unanswerable questions", async () => {
    const made = says({ answerable: true, answer: "He has 98765 runs." });
    expect(await answerQuestion("demo", "career runs?", made)).toBe(REFUSAL);
    expect(await answerQuestion("demo", "who wins?", says({ answerable: false }))).toBe(REFUSAL);
  });
});
