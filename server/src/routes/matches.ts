import { Router } from "express";
import { query } from "../db/pool.js";
import type { MatchRow } from "../feed/balls.js";
import { HttpError } from "../middleware/error.js";

export const matchesRouter = Router();

function toMatch(row: MatchRow) {
  return {
    id: row.id,
    title: row.title,
    teamA: row.team_a,
    teamB: row.team_b,
    venue: row.venue,
    oversPerInnings: row.overs_per_innings,
    status: row.status,
    isDemo: row.is_demo,
    createdAt: row.created_at.toISOString(),
  };
}

// GET /api/matches -> { "matches": [...] }  (live matches first)
matchesRouter.get("/matches", async (_req, res) => {
  const rows = await query<MatchRow>(
    `SELECT * FROM matches
     ORDER BY (status = 'live') DESC, created_at DESC`,
  );
  res.json({ matches: rows.map(toMatch) });
});

// GET /api/matches/:id -> { "match": {...} }
matchesRouter.get("/matches/:id", async (req, res) => {
  const rows = await query<MatchRow>("SELECT * FROM matches WHERE id = $1", [req.params.id]);
  const row = rows[0];
  if (!row) throw new HttpError(404, "Match not found");
  res.json({ match: toMatch(row) });
});
