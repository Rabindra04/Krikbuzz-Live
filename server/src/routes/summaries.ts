import { Router } from "express";
import { query } from "../db/pool.js";
import { getMatch } from "../feed/balls.js";

export const summariesRouter = Router();

// GET /api/matches/:id/summaries -> the last two finished innings, newest first
summariesRouter.get("/matches/:id/summaries", async (req, res) => {
  const match = await getMatch(String(req.params.id));
  const summaries = await query(
    "SELECT game, innings, summary, highlights FROM innings_summaries WHERE match_id = $1 ORDER BY game DESC, innings DESC LIMIT 2",
    [match.id],
  );
  res.json({ summaries });
});
