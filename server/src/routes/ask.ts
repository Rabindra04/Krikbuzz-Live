import { Router } from "express";
import { z } from "zod";
import { answerQuestion } from "../ask/ask.js";
import { getMatch } from "../feed/balls.js";
import { requireAuth } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { parse } from "../validate.js";

export const askRouter = Router();

const schema = z.object({ question: z.string().trim().min(1, "Ask a question").max(300, "Question is too long") });

// At most 5 questions per 30 s per fan, to protect the AI quota. Counted per server.
const recent = new Map<string, number[]>();

// POST /api/matches/:id/ask {question} (login) -> { "answer" }
askRouter.post("/matches/:id/ask", requireAuth, async (req, res) => {
  const { question } = parse(schema, req.body);
  const match = await getMatch(String(req.params.id));
  const now = Date.now();
  const times = (recent.get(req.user!.id) ?? []).filter((t) => now - t < 30_000);
  if (times.length >= 5) throw new HttpError(429, "Too many questions. Wait a few seconds.", "rate_limited");
  recent.set(req.user!.id, [...times, now]);
  res.json({ answer: await answerQuestion(match.id, question) });
});
