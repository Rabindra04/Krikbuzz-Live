import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCommentator } from "../src/commentary/service.js";
import { isSafeLine } from "../src/commentary/lines.js";
import { runMigrations } from "../src/db/migrate.js";
import { closePool } from "../src/db/pool.js";
import { appendNextBall, ballsSince, type Ball } from "../src/feed/balls.js";

beforeAll(async () => void (await runMigrations()));
afterAll(closePool);

async function newBall(): Promise<Ball> {
  return (await appendNextBall("demo"))!;
}
const stored = async (seq: number) => (await ballsSince("demo", seq - 1))[0]!.commentary;

describe("commentary", () => {
  it("stores the AI line without the ball waiting for it", async () => {
    const ball = await newBall();
    expect(ball.commentary).toBeNull();
    const c = createCommentator(async (balls) => JSON.stringify({ [balls[0]!.seq]: "Lovely stuff!" }));
    c.add("demo", ball.seq);
    await c.flush();
    expect(await stored(ball.seq)).toBe("Lovely stuff!");
  });

  it("uses a plain line when the AI fails", async () => {
    const ball = await newBall();
    const c = createCommentator(async () => Promise.reject(new Error("429")));
    c.add("demo", ball.seq);
    await c.flush();
    expect(await stored(ball.seq)).toContain(ball.striker);
  });

  it("rejects made-up figures", async () => {
    const ball = await newBall();
    expect(isSafeLine("That makes 987 for him", ball)).toBe(false);
    expect(isSafeLine("Well bowled.", ball)).toBe(true);
  });
});
