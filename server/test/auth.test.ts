import request from "supertest";
import jwt from "jsonwebtoken";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { hashPassword, verifyPassword } from "../src/auth/password.js";
import { seedAdmin } from "../src/auth/seed-admin.js";
import { setRole } from "../src/auth/users.js";
import { config } from "../src/config.js";
import { runMigrations } from "../src/db/migrate.js";
import { closePool, query } from "../src/db/pool.js";

const app = createApp();
// Every test account uses this ending, so they are easy to remove afterwards.
const DOMAIN = "@auth-test.krikbuzz.invalid";
const run = Date.now().toString(36);
const email = (name: string) => `${name}-${run}${DOMAIN}`;

async function cleanup() {
  await query("DELETE FROM users WHERE email LIKE $1", [`%${DOMAIN}`]);
}

async function signup(name: string, password = "secret123") {
  return request(app).post("/api/auth/signup").send({ email: email(name), password, name });
}

beforeAll(async () => {
  await runMigrations();
  await cleanup();
});

afterAll(async () => {
  await cleanup();
  await closePool();
});

describe("POST /api/auth/signup", () => {
  it("creates a fan and returns { token, user } without the password", async () => {
    const res = await signup("asha");
    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe("string");
    expect(res.body.user).toMatchObject({ email: email("asha"), name: "asha", role: "fan" });
    expect(typeof res.body.user.id).toBe("string");
    expect(JSON.stringify(res.body)).not.toMatch(/password|secret123/i);

    const rows = await query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE email = $1",
      [email("asha")],
    );
    expect(rows[0]!.password_hash).not.toContain("secret123");
  });

  it("ignores a role sent by the client: nobody can sign up as admin", async () => {
    const res = await request(app)
      .post("/api/auth/signup")
      .send({ email: email("sneaky"), password: "secret123", name: "Sneaky", role: "admin" });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe("fan");
  });

  it("refuses the same email twice, whatever the letter case (409)", async () => {
    const res = await request(app)
      .post("/api/auth/signup")
      .send({ email: email("asha").toUpperCase(), password: "another123", name: "Copy" });
    expect(res.status).toBe(409);
  });

  it("refuses missing or bad input with 400", async () => {
    const bad = [
      {},
      { email: "not-an-email", password: "secret123", name: "A" },
      { email: email("short"), password: "12345", name: "A" },
      { email: email("noname"), password: "secret123", name: "   " },
      { email: email("types"), password: 12345678, name: "A" },
    ];
    for (const body of bad) {
      const res = await request(app).post("/api/auth/signup").send(body);
      expect(res.status).toBe(400);
      expect(typeof res.body.error).toBe("string");
    }
  });
});

describe("POST /api/auth/login", () => {
  it("returns { token, user } for the right password", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: `  ${email("asha").toUpperCase()} `, password: "secret123" });
    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe("string");
    expect(res.body.user).toMatchObject({ email: email("asha"), role: "fan" });
  });

  it("answers 401 with the same message for a wrong password and an unknown email", async () => {
    const wrong = await request(app)
      .post("/api/auth/login")
      .send({ email: email("asha"), password: "wrong-password" });
    const unknown = await request(app)
      .post("/api/auth/login")
      .send({ email: email("nobody"), password: "secret123" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it("answers 400 when a field is missing", async () => {
    const res = await request(app).post("/api/auth/login").send({ email: email("asha") });
    expect(res.status).toBe(400);
  });
});

describe("Bearer token", () => {
  it("GET /api/auth/me returns the logged-in user", async () => {
    const { body } = await signup("ravi");
    const res = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${body.token}`);
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual(body.user);
  });

  it("answers 401 without a token, with a wrong scheme, or with a fake, changed or expired token", async () => {
    const { body } = await signup("meera");
    const forged = jwt.sign({}, "x".repeat(40), { subject: body.user.id, algorithm: "HS256" });
    const unsigned = jwt.sign({}, "", { subject: body.user.id, algorithm: "none" });
    const expired = jwt.sign({}, config.jwtSecret, {
      subject: body.user.id,
      algorithm: "HS256",
      expiresIn: -10,
    });
    const headers = [
      undefined,
      body.token,
      `Basic ${body.token}`,
      "Bearer not-a-token",
      `Bearer ${body.token}x`,
      `Bearer ${forged}`,
      `Bearer ${unsigned}`,
      `Bearer ${expired}`,
    ];
    for (const header of headers) {
      const req = request(app).get("/api/auth/me");
      if (header) req.set("Authorization", header);
      const res = await req;
      expect(res.status, String(header)).toBe(401);
    }
  });

  it("stops working when the account is deleted", async () => {
    const { body } = await signup("gone");
    await query("DELETE FROM users WHERE id = $1", [body.user.id]);
    const res = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${body.token}`);
    expect(res.status).toBe(401);
  });
});

describe("roles are enforced on the server", () => {
  it("admin-only address: 401 with no login, 403 for a fan, 200 for an admin", async () => {
    const { body } = await signup("kiran");
    const auth = { Authorization: `Bearer ${body.token}` };

    expect((await request(app).get("/api/admin/users")).status).toBe(401);

    const asFan = await request(app).get("/api/admin/users").set(auth);
    expect(asFan.status).toBe(403);
    expect(asFan.body.users).toBeUndefined();

    // The role lives in the database, so the SAME token works once the user is promoted...
    await setRole(email("kiran"), "admin");
    const asAdmin = await request(app).get("/api/admin/users").set(auth);
    expect(asAdmin.status).toBe(200);
    expect(asAdmin.body.users.some((u: { email: string }) => u.email === email("kiran"))).toBe(true);
    expect(JSON.stringify(asAdmin.body)).not.toMatch(/password|scrypt/i);

    // ...and stops working as soon as the role is taken away.
    await setRole(email("kiran"), "fan");
    expect((await request(app).get("/api/admin/users").set(auth)).status).toBe(403);
  });

  it("a token that claims to be admin does not make a fan an admin", async () => {
    const { body } = await signup("claimer");
    const token = jwt.sign({ role: "admin" }, config.jwtSecret, {
      subject: body.user.id,
      algorithm: "HS256",
    });
    const res = await request(app).get("/api/admin/users").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(403);
  });
});

describe("first admin account", () => {
  it("is created from ADMIN_EMAIL / ADMIN_PASSWORD and never overwrites an existing fan", async () => {
    const saved = { email: config.adminEmail, password: config.adminPassword };
    try {
      config.adminEmail = email("boss");
      config.adminPassword = "boss-password";
      await seedAdmin();
      await seedAdmin(); // safe to run twice
      const login = await request(app)
        .post("/api/auth/login")
        .send({ email: email("boss"), password: "boss-password" });
      expect(login.status).toBe(200);
      expect(login.body.user.role).toBe("admin");

      config.adminEmail = email("asha"); // already a fan
      await seedAdmin();
      const rows = await query<{ role: string }>("SELECT role FROM users WHERE email = $1", [
        email("asha"),
      ]);
      expect(rows[0]!.role).toBe("fan");
    } finally {
      config.adminEmail = saved.email;
      config.adminPassword = saved.password;
    }
  });
});

describe("password hashing", () => {
  it("gives a different hash each time and only accepts the right password", async () => {
    const a = await hashPassword("secret123");
    const b = await hashPassword("secret123");
    expect(a).not.toBe(b);
    expect(await verifyPassword("secret123", a)).toBe(true);
    expect(await verifyPassword("secret124", a)).toBe(false);
    expect(await verifyPassword("secret123", "garbage")).toBe(false);
  });
});
