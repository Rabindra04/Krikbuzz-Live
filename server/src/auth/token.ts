import jwt from "jsonwebtoken";
import { config } from "../config.js";

/**
 * A login token only says WHO the user is (their id). The role is read from the
 * database on every request, so making someone an admin, or removing it, takes
 * effect straight away and a token can never claim a role by itself.
 */
export function signToken(userId: string): string {
  return jwt.sign({}, config.jwtSecret, {
    algorithm: "HS256",
    subject: userId,
    expiresIn: config.jwtTtlSeconds,
  });
}

/** Returns the user id inside a valid token, or null if it is fake, changed or expired. */
export function verifyToken(token: string): string | null {
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] });
    if (typeof payload === "string" || typeof payload.sub !== "string") return null;
    return payload.sub;
  } catch {
    return null;
  }
}
