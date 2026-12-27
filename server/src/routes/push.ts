import { Router } from "express";
import { z } from "zod";
import { getMatch } from "../feed/balls.js";
import { requireAuth } from "../middleware/auth.js";
import { isPushEndpoint, pushKeys, subscribe, unsubscribe } from "../push/push.js";
import { parse } from "../validate.js";

export const pushRouter = Router();

const endpoint = z.string().max(1000).refine(isPushEndpoint, "Not a browser push address");
const subscription = z.object({
  endpoint,
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}=?$/, "Bad key"),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}(==)?$/, "Bad key"),
  }),
});

// GET /api/push/key -> { key } : what the browser needs to subscribe
pushRouter.get("/push/key", async (_req, res) => {
  res.json({ key: (await pushKeys()).publicKey });
});

// POST /api/matches/:id/push {endpoint, keys} (login): wicket alerts on
pushRouter.post("/matches/:id/push", requireAuth, async (req, res) => {
  const input = parse(subscription, req.body);
  const match = await getMatch(String(req.params.id));
  await subscribe(match.id, req.user!.id, input);
  res.status(201).json({ subscribed: true });
});

// DELETE /api/matches/:id/push {endpoint} (login): wicket alerts off
pushRouter.delete("/matches/:id/push", requireAuth, async (req, res) => {
  const input = parse(z.object({ endpoint }), req.body);
  await unsubscribe(String(req.params.id), req.user!.id, input.endpoint);
  res.json({ subscribed: false });
});
