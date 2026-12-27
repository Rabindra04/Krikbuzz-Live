import { Router } from "express";
import { z } from "zod";
import { appendNextBall, ballsSince, getMatch, type Ball } from "../feed/balls.js";
import { getScoreboard } from "../feed/scoreboard.js";
import { adminOnly } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { parse } from "../validate.js";

export const feedRouter = Router();

// GET /api/matches/:id/balls?since=<seq> -> { "balls": [...] }
// Every stored ball with a seq greater than `since`, oldest first. Without `since`: all of them.
feedRouter.get("/matches/:id/balls", async (req, res) => {
  const raw = req.query.since;
  let since = 0;
  if (raw !== undefined) {
    if (typeof raw !== "string" || !/^\d{1,9}$/.test(raw)) {
      throw new HttpError(400, "since must be a whole number, 0 or more", "invalid_input");
    }
    since = Number(raw);
  }
  await getMatch(req.params.id); // 404 for an unknown match
  res.json({ balls: await ballsSince(req.params.id, since) });
});

// GET /api/matches/:id/scoreboard -> { "scoreboard": {...} }
feedRouter.get("/matches/:id/scoreboard", async (req, res) => {
  res.json({ scoreboard: await getScoreboard(req.params.id) });
});

const simulateSchema = z.object({
  balls: z
    .number({ invalid_type_error: "balls must be a whole number from 1 to 120" })
    .int("balls must be a whole number from 1 to 120")
    .min(1, "balls must be a whole number from 1 to 120")
    .max(120, "balls must be a whole number from 1 to 120")
    .default(1),
});

// POST /api/matches/:id/simulate {balls?: 1..120}  (admin only) -> { "balls": [...] }
// Plays the next ball(s) of the match right now, on top of the automatic ones.
feedRouter.post("/matches/:id/simulate", ...adminOnly, async (req, res) => {
  const { balls: count } = parse(simulateSchema, req.body);
  const matchId = String(req.params.id);
  const played: Ball[] = [];
  for (let i = 0; i < count; i++) {
    const ball = await appendNextBall(matchId);
    if (ball) played.push(ball);
  }
  res.json({ balls: played });
});
