import { existsSync } from "node:fs";
import path from "node:path";
import cors from "cors";
import express from "express";
import { config } from "./config.js";
import { errorHandler, notFound } from "./middleware/error.js";
import { adminRouter } from "./routes/admin.js";
import { summariesRouter } from "./routes/summaries.js";
import { askRouter } from "./routes/ask.js";
import { authRouter } from "./routes/auth.js";
import { chatRouter } from "./routes/chat.js";
import { feedRouter } from "./routes/feed.js";
import { healthRouter } from "./routes/health.js";
import { matchesRouter } from "./routes/matches.js";
import { pushRouter } from "./routes/push.js";
import { predictionsRouter } from "./routes/predictions.js";

// The built web app (npm run build). Served from here so the live site has one address.
const WEB_DIST = path.resolve(import.meta.dirname, "../../web/dist");

/** Builds the Express app. Kept separate from index.ts so tests can use it without opening a port. */
export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: config.corsOrigins }));
  app.use(express.json({ limit: "32kb" }));

  app.use("/api", healthRouter);
  app.use("/api", authRouter);
  app.use("/api", matchesRouter);
  app.use("/api", feedRouter);
  app.use("/api", predictionsRouter);
  app.use("/api", chatRouter);
  app.use("/api", askRouter);
  app.use("/api", summariesRouter);
  app.use("/api", pushRouter);
  app.use("/api", adminRouter);

  if (existsSync(path.join(WEB_DIST, "index.html"))) {
    app.use(express.static(WEB_DIST));
    // Page addresses such as /?match=demo open the app; unknown /api paths stay 404.
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api") || path.extname(req.path)) return next();
      res.sendFile("index.html", { root: WEB_DIST });
    });
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
