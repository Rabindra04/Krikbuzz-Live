import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/auth/password.js";
import { signToken } from "../src/auth/token.js";
import { createUser } from "../src/auth/users.js";
import { isAllowed } from "../src/chat/moderate.js";
import { isObviousAbuse } from "../src/chat/wordFilter.js";
import { config } from "../src/config.js";
import { runMigrations } from "../src/db/migrate.js";
import { closePool, query } from "../src/db/pool.js";
import { attachHub, type Hub } from "../src/ws/hub.js";

const app = createApp();
const run = Date.now().toString(36);
const DOMAIN = "@chat-test.krikbuzz.invalid";
const MATCH = `chat-test-${run}`;
let server: http.Server;
let hub: Hub;
let count = 0;

async function makeFan() {
  const name = `Fan${++count}`;
  const user = await createUser({
    email: `${name}-${run}${DOMAIN}`,
    passwordHash: await hashPassword("secret123"),
    name,
  });
  return { name, id: user!.id, auth: { Authorization: `Bearer ${signToken(user!.id)}` } };
}
type Fan = Awaited<ReturnType<typeof makeFan>>;
const say = (fan: Fan, text: unknown, match = MATCH) =>
  request(app).post(`/api/matches/${match}/chat`).set(fan.auth).send({ text });
const history = async () => (await request(app).get(`/api/matches/${MATCH}/chat`)).body.messages;

beforeAll(async () => {
  await runMigrations();
  await query("INSERT INTO matches (id, title, team_a, team_b, status) VALUES ($1, 'T', 'A', 'B', 'live')", [MATCH]);
  server = http.createServer(app);
  hub = attachHub(server);
  await new Promise<void>((r) => server.listen(0, r));
});

afterAll(async () => {
  hub.close();
  await new Promise((r) => server.close(r));
  await query("DELETE FROM matches WHERE id = $1", [MATCH]);
  await query("DELETE FROM users WHERE email LIKE $1", [`%${DOMAIN}`]);
  await closePool();
});

afterEach(() => {
  config.geminiApiKey = "";
  vi.unstubAllGlobals();
});

describe("POST /api/matches/:id/chat", () => {
  it("needs a login, some text and a real match", async () => {
    const fan = await makeFan();
    expect((await request(app).post(`/api/matches/${MATCH}/chat`).send({ text: "hi" })).status).toBe(401);
    for (const bad of ["", "   ", "x".repeat(501), 5, undefined]) {
      expect((await say(fan, bad)).status, String(bad)).toBe(400);
    }
    expect((await say(fan, "hi", "nope")).status).toBe(404);
  });

  it("stores the message and sends it to everyone watching", async () => {
    const fan = await makeFan();
    const socket = new WebSocket(`ws://localhost:${(server.address() as AddressInfo).port}/ws?matchId=${MATCH}`);
    const got: unknown[] = [];
    socket.on("message", (d) => got.push(JSON.parse(String(d))));
    await new Promise((r) => socket.on("open", r));
    await new Promise((r) => setTimeout(r, 150));

    const res = await say(fan, "  What a shot!\u0000 ");
    expect(res.status).toBe(201);
    expect(res.body.message).toMatchObject({ type: "chat", name: fan.name, text: "What a shot!", matchId: MATCH });
    await vi.waitFor(() => expect(got).toEqual([res.body.message]));
    expect((await history()).at(-1)).toEqual(res.body.message);
    expect(JSON.stringify(await history())).not.toContain("@");
    socket.close();
  });

  it("blocks abuse with 422 and does not store it", async () => {
    const fan = await makeFan();
    const before = (await history()).length;
    for (const text of ["you fucking idiot", "F.U.C.K this", "chutiya umpire", "go die"]) {
      const res = await say(fan, text);
      expect([res.status, res.body.code], text).toEqual([422, "blocked"]);
    }
    expect(await history()).toHaveLength(before);
  });

  it("allows 5 messages in 10 seconds per fan, then 429 until the window passes", async () => {
    const [fan, other] = [await makeFan(), await makeFan()];
    const results = await Promise.all(Array.from({ length: 9 }, (_, i) => say(fan, `msg ${i}`)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    const limited = results.filter((r) => r.status === 429);
    expect(limited).toHaveLength(4);
    expect(Number(limited[0]!.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    expect(Number(limited[0]!.headers["retry-after"])).toBeLessThanOrEqual(10);
    expect((await say(other, "not limited")).status).toBe(201);

    // Pretend those messages were sent 11 seconds ago.
    await query("UPDATE chat_attempts SET at = at - interval '11 seconds' WHERE user_id = $1", [fan.id]);
    expect((await say(fan, "back again")).status).toBe(201);
  });
});

describe("moderation", () => {
  it("leaves cricket talk alone", () => {
    for (const text of ["He killed that ball!", "What a class assist", "Scunthorpe fans here", "He is from Niger", "Bowling was terrible today", "a b c d", "Need 10 off 3"]) {
      expect(isObviousAbuse(text), text).toBe(false);
    }
  });

  const gemini = (reply: () => Response) => {
    config.geminiApiKey = "test-key";
    const fake = vi.fn(async (_url: string, _init: RequestInit) => reply());
    vi.stubGlobal("fetch", fake);
    return fake;
  };
  const answer = (text: string) => () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));

  it("follows the AI's verdict, with the key in a header and the message as data", async () => {
    const fake = gemini(answer('{"allowed": false}'));
    expect(await isAllowed("you people are subhuman")).toBe(false);
    const [url, init] = fake.mock.calls[0]!;
    expect(url).toContain(":generateContent");
    expect(url).not.toContain("test-key");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
    expect(JSON.parse(String(init.body)).contents[0].parts[0].text).toContain("you people are subhuman");

    gemini(answer('{"allowed": true}'));
    expect(await isAllowed("great over")).toBe(true);
    gemini(() => new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } })));
    expect(await isAllowed("something vile")).toBe(false);
  });

  it("keeps chat open on the word filter when the AI fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    gemini(() => new Response("{}", { status: 429 }));
    expect(await isAllowed("great over")).toBe(true);
    expect(await isAllowed("you bastard")).toBe(false);
  });
});
