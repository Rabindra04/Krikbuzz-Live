import { Router } from "express";
import { z } from "zod";
import { recentMessages, saveMessage, takeChatSlot } from "../chat/messages.js";
import { isAllowed } from "../chat/moderate.js";
import { getMatch } from "../feed/balls.js";
import { requireAuth } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { parse } from "../validate.js";

export const chatRouter = Router();

const schema = z.object({
  // Control characters are removed first; the database cannot store some of them.
  text: z
    .string()
    .transform((s) => s.replace(/[\u0000-\u001f\u007f]+/g, " ").trim())
    .pipe(z.string().min(1, "Write a message").max(500, "Message is too long (500 characters at most)")),
});

// GET /api/matches/:id/chat -> { "messages": [last 50, oldest first] }
chatRouter.get("/matches/:id/chat", async (req, res) => {
  const match = await getMatch(String(req.params.id));
  res.json({ messages: await recentMessages(match.id) });
});

// POST /api/matches/:id/chat {text} (login) -> 201 { "message" }
// 429 after 5 messages in 10 seconds, 422 when moderation blocks it.
chatRouter.post("/matches/:id/chat", requireAuth, async (req, res) => {
  const { text } = parse(schema, req.body);
  const match = await getMatch(String(req.params.id));

  const wait = await takeChatSlot(req.user!.id);
  if (wait > 0) {
    res.setHeader("Retry-After", String(wait));
    throw new HttpError(429, `Slow down. Try again in ${wait} s.`, "rate_limited");
  }
  if (!(await isAllowed(text))) {
    throw new HttpError(422, "Message blocked: keep it respectful", "blocked");
  }
  res.status(201).json({ message: await saveMessage(match.id, req.user!.id, text) });
});
