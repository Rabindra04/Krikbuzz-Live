import { Router } from "express";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { getMatch } from "../feed/balls.js";
import { requireAuth, userFromToken } from "../middleware/auth.js";
import { createPrediction, leaderboard, nextOver, predictionsOf } from "../predict/predictions.js";
import { BUCKETS } from "../predict/rules.js";
import { parse } from "../validate.js";

export const predictionsRouter = Router();

const schema = z.object({
  innings: z.number().int("innings must be 1 or 2").min(1, "innings must be 1 or 2").max(2, "innings must be 1 or 2"),
  over: z.number().int("over must be a whole number, 0 or more").min(0, "over must be a whole number, 0 or more"),
  bucket: z.enum(BUCKETS, { errorMap: () => ({ message: "bucket must be 0-5, 6-10 or 11+" }) }),
});

// POST /api/matches/:id/predictions {innings, over, bucket} -> 201 { prediction }
predictionsRouter.post("/matches/:id/predictions", requireAuth, async (req, res) => {
  const input = parse(schema, req.body);
  const prediction = await createPrediction(String(req.params.id), req.user!.id, input);
  res.status(201).json({ prediction });
});

// GET /api/matches/:id/predictions (logged in) -> { next: {game,innings,over}, predictions: [mine] }
predictionsRouter.get("/matches/:id/predictions", requireAuth, async (req, res) => {
  const match = await getMatch(String(req.params.id));
  res.json({
    next: await nextOver(pool, match),
    predictions: await predictionsOf(match.id, req.user!.id),
  });
});

// GET /api/matches/:id/leaderboard -> { leaderboard: [top 20], me }  (me: only with a login)
predictionsRouter.get("/matches/:id/leaderboard", async (req, res) => {
  const match = await getMatch(String(req.params.id));
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
  const user = token ? await userFromToken(token) : null;
  res.json(await leaderboard(match.id, user?.id ?? null));
});
