import { randomBytes } from "node:crypto";
import path from "node:path";
import dotenv from "dotenv";

// The .env file lives in the project root (two folders above src/ or dist/).
dotenv.config({ path: path.resolve(import.meta.dirname, "../../.env") });

const isProduction = process.env.NODE_ENV === "production";

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === "") {
    throw new Error(`Missing environment variable ${name}. Copy .env.example to .env.`);
  }
  return value;
}

/**
 * The key that signs login tokens. It must be set (and be the same on every
 * instance) in production. On a developer machine a missing key is replaced by
 * a random one, which simply means everyone has to log in again after a restart.
 */
function jwtSecret(): string {
  const value = process.env.JWT_SECRET ?? "";
  if (value.length >= 32) return value;
  if (isProduction) {
    throw new Error("JWT_SECRET must be set to at least 32 characters in production.");
  }
  if (process.env.NODE_ENV !== "test") {
    console.warn(
      "[auth] JWT_SECRET is missing or shorter than 32 characters. Using a temporary key: " +
        "logins stop working when the server restarts. Add JWT_SECRET to your .env file.",
    );
  }
  return randomBytes(48).toString("hex");
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export const config = {
  isProduction,
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required(
    "DATABASE_URL",
    "postgres://krikbuzz:krikbuzz@localhost:5432/krikbuzz",
  ),
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
  corsOrigins: (process.env.CORS_ORIGIN ?? "http://localhost:5173")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  jwtSecret: jwtSecret(),
  /** How long a login token stays valid, in seconds (default 7 days). */
  jwtTtlSeconds: Number(process.env.JWT_TTL_SECONDS ?? 7 * 24 * 60 * 60),
  /** Play the demo match automatically. Set SIMULATOR_ENABLED=false to switch it off. */
  simulatorEnabled: (process.env.SIMULATOR_ENABLED ?? "true").toLowerCase() !== "false",
  /** Time between two balls of the demo match. Kept between 0.25 and 3 seconds. */
  simIntervalMs: clamp(Number(process.env.SIM_INTERVAL_MS ?? 2000) || 2000, 250, 3000),
  /** The demo match loops forever; only this many of its latest games stay in the database. */
  simKeepGames: clamp(Math.floor(Number(process.env.SIM_KEEP_GAMES ?? 3) || 3), 2, 1000),
  /** The AI key. Tests never use a real one. */
  geminiApiKey:
    process.env.NODE_ENV === "test" || process.env.GEMINI_API_KEY === "paste-your-key-here"
      ? ""
      : (process.env.GEMINI_API_KEY ?? "").trim(),
  geminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
  /** How often queued balls are sent for commentary. Longer = fewer AI calls. */
  commentaryIntervalMs: clamp(Number(process.env.COMMENTARY_INTERVAL_MS ?? 8000) || 8000, 2000, 60_000),
  /** Optional first admin account, created at start-up if it does not exist yet. */
  adminEmail: (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD ?? "",
  adminName: process.env.ADMIN_NAME ?? "Admin",
};
