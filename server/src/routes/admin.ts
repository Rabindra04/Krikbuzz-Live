import { Router } from "express";
import { toPublicUser, type UserRow } from "../auth/users.js";
import { query } from "../db/pool.js";
import { adminOnly } from "../middleware/auth.js";

export const adminRouter = Router();

// GET /api/admin/users (admin only) -> { users: [...] }, newest first.
adminRouter.get("/admin/users", ...adminOnly, async (_req, res) => {
  const rows = await query<UserRow>("SELECT * FROM users ORDER BY created_at DESC LIMIT 200");
  res.json({ users: rows.map(toPublicUser) });
});
