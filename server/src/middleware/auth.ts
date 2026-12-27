import type { NextFunction, Request, RequestHandler, Response } from "express";
import { verifyToken } from "../auth/token.js";
import { findUserById, toPublicUser, type PublicUser, type Role } from "../auth/users.js";
import { HttpError } from "./error.js";

declare module "express-serve-static-core" {
  interface Request {
    /** Set by requireAuth. */
    user?: PublicUser;
  }
}

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1]! : null;
}

/** Turns a token into the current user, read fresh from the database. */
export async function userFromToken(token: string): Promise<PublicUser | null> {
  const userId = verifyToken(token);
  if (!userId) return null;
  const row = await findUserById(userId);
  return row ? toPublicUser(row) : null;
}

/** The request must carry "Authorization: Bearer <token>". Otherwise 401. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = bearerToken(req);
  if (!token) throw new HttpError(401, "Log in first", "unauthenticated");
  const user = await userFromToken(token);
  if (!user) throw new HttpError(401, "Your login is not valid any more, log in again", "unauthenticated");
  req.user = user;
  next();
}

/** Use after requireAuth. The user must have one of the given roles. Otherwise 403. */
export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) throw new HttpError(401, "Log in first", "unauthenticated");
    if (!roles.includes(req.user.role)) {
      throw new HttpError(403, "You are not allowed to do this", "forbidden");
    }
    next();
  };
}

/** Shortcut for admin-only addresses, used as `...adminOnly`: 401 without a login, 403 for fans. */
export const adminOnly: RequestHandler[] = [requireAuth, requireRole("admin")];
