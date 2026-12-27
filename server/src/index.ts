import http from "node:http";
import { createApp } from "./app.js";
import { startSummaries } from "./summary/summary.js";
import { startBridge } from "./bus/bridge.js";
import { startCommentary } from "./commentary/service.js";
import { seedAdmin } from "./auth/seed-admin.js";
import { config } from "./config.js";
import { runMigrations } from "./db/migrate.js";
import { closePool } from "./db/pool.js";
import { startDemoSimulators } from "./feed/simulator.js";
import { startPush } from "./push/push.js";
import { hasLlm } from "./llm/gemini.js";
import { attachHub } from "./ws/hub.js";

async function main() {
  const applied = await runMigrations();
  if (applied.length) console.log(`[db] applied migrations: ${applied.join(", ")}`);
  await seedAdmin();
  console.log(
    hasLlm()
      ? `[ai] using ${config.geminiModel} (check it with: npm run check-ai)`
      : "[ai] no GEMINI_API_KEY: chat moderation uses the word filter only",
  );

  // One http server for both: the Express API and the WebSocket hub at /ws.
  const server = http.createServer(createApp());
  const hub = attachHub(server);
  const bridge = startBridge(config.redisUrl);
  server.listen(config.port, () => {
    console.log(`[api] Krikbuzz Live listening on http://localhost:${config.port}`);
  });

  const stopCommentary = startCommentary();
  const stopSummaries = startSummaries();
  const stopPush = startPush();

  // The always-live demo match: a new ball every few seconds, forever.
  const stopSimulators = config.simulatorEnabled
    ? await startDemoSimulators(config.simIntervalMs)
    : () => {};

  const shutdown = (signal: string) => {
    console.log(`[api] ${signal} received, shutting down`);
    stopSimulators();
    stopCommentary();
    stopSummaries();
    stopPush();
    bridge.stop();
    hub.close(); // tell fans to reconnect; otherwise open sockets keep the server alive
    server.close(() => {
      closePool().finally(() => process.exit(0));
    });
    // Do not hang forever if a connection refuses to close.
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("[api] failed to start", err);
  process.exit(1);
});
