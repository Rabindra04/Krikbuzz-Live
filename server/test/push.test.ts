import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { runMigrations } from "../src/db/migrate.js";
import { closePool, query } from "../src/db/pool.js";
import { isPushEndpoint, notifyWicket, pushKeys } from "../src/push/push.js";
import type { Ball } from "../src/feed/balls.js";

const app = createApp();
let auth = "";
const sub = {
  endpoint: `https://fcm.googleapis.com/fcm/send/test-${Date.now()}`,
  keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
};
const wicket = {
  matchId: "demo", battingTeam: "Mumbai Mavericks", striker: "Rohan Kulkarni", bowler: "Naveen Raj",
  dismissed: "Rohan Kulkarni", wicketKind: "bowled", score: { runs: 45, wickets: 2, overs: "6.1" },
} as Ball;

beforeAll(async () => {
  await runMigrations();
  const res = await request(app)
    .post("/api/auth/signup")
    .send({ email: `push-${Date.now()}@test.local`, password: "secret123", name: "Pia" });
  auth = `Bearer ${res.body.token}`;
});
afterAll(async () => {
  await query("DELETE FROM push_subscriptions WHERE endpoint = $1", [sub.endpoint]);
  await closePool();
});

describe("wicket alerts", () => {
  it("gives out one public key that stays the same", async () => {
    const res = await request(app).get("/api/push/key");
    expect(res.body.key).toBe((await pushKeys()).publicKey);
    expect(res.body).not.toHaveProperty("privateKey");
  });

  it("only accepts real push services", () => {
    expect(isPushEndpoint(sub.endpoint)).toBe(true);
    for (const bad of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://fcm.googleapis.com.evil.com/x", "https://169.254.169.254/"]) {
      expect(isPushEndpoint(bad), bad).toBe(false);
    }
  });

  it("needs a login and a valid address", async () => {
    expect((await request(app).post("/api/matches/demo/push").send(sub)).status).toBe(401);
    const bad = { ...sub, endpoint: "https://example.com/x" };
    expect((await request(app).post("/api/matches/demo/push").set("Authorization", auth).send(bad)).status).toBe(400);
  });

  it("sends a wicket, then forgets a browser that has gone", async () => {
    expect((await request(app).post("/api/matches/demo/push").set("Authorization", auth).send(sub)).status).toBe(201);
    const send = vi.fn().mockResolvedValue(undefined);
    await notifyWicket(wicket, send);
    const mine = send.mock.calls.find(([s]) => s.endpoint === sub.endpoint)!;
    expect(JSON.parse(mine[1]).title).toBe("WICKET! Mumbai Mavericks 45/2");

    await notifyWicket(wicket, vi.fn().mockRejectedValue({ statusCode: 410 }));
    expect(await query("SELECT 1 FROM push_subscriptions WHERE endpoint = $1", [sub.endpoint])).toHaveLength(0);
  });
});
