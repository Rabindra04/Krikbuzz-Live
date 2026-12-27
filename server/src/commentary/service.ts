import { config } from "../config.js";
import { query } from "../db/pool.js";
import { toBall, type Ball, type BallRow } from "../feed/balls.js";
import { feedEvents } from "../feed/events.js";
import { askGemini, hasLlm } from "../llm/gemini.js";
import { ballFacts, isSafeLine, templateLine } from "./lines.js";

const SYSTEM =
  "You are a lively cricket commentator. For EACH ball in the JSON array write one short line (under 20 words). " +
  "Use only that ball's own fields: never mention other balls, the score, the over, or anything not given. " +
  'Reply with only a JSON object that maps each seq to its line, like {"12":"..."}.';

const MAX_BATCH = 20;
const MAX_QUEUE = 120;
const PAUSE_AFTER_ERROR_MS = 60_000;

export type Ask = (balls: Ball[]) => Promise<string>;

const askAi: Ask = (balls) =>
  askGemini({ system: SYSTEM, prompt: JSON.stringify(balls.map(ballFacts)), json: true, timeoutMs: 8000 });

/**
 * Writes commentary in the background. Balls are never held back: they go out
 * first, and their lines follow. Several balls share one AI call, so a free
 * key is not used up.
 */
export function createCommentator(ask: Ask | null = hasLlm() ? askAi : null) {
  let queue: { matchId: string; seq: number }[] = [];
  let busy = false;
  let pausedUntil = 0;

  const add = (matchId: string, seq: number) => {
    queue.push({ matchId, seq });
    queue = queue.slice(-MAX_QUEUE);
  };

  async function flush(): Promise<void> {
    if (busy || !queue.length) return;
    busy = true;
    try {
      const matchId = queue[0]!.matchId;
      const seqs = queue.filter((q) => q.matchId === matchId).slice(0, MAX_BATCH).map((q) => q.seq);
      queue = queue.filter((q) => q.matchId !== matchId || !seqs.includes(q.seq));
      const rows = await query<BallRow>(
        "SELECT * FROM balls WHERE match_id = $1 AND seq = ANY($2) AND commentary IS NULL ORDER BY seq",
        [matchId, seqs],
      );
      const balls = rows.map(toBall);
      if (!balls.length) return;

      let lines: Record<string, unknown> = {};
      if (ask && Date.now() >= pausedUntil) {
        try {
          lines = JSON.parse(await ask(balls)) ?? {};
        } catch (err) {
          pausedUntil = Date.now() + PAUSE_AFTER_ERROR_MS;
          console.warn(`[commentary] using plain lines for a minute: ${(err as Error).message}`);
        }
      }
      for (const ball of balls) {
        const line = lines[ball.seq];
        const text = isSafeLine(line, ball) ? line.trim() : templateLine(ball);
        await query("UPDATE balls SET commentary = $3 WHERE match_id = $1 AND seq = $2", [matchId, ball.seq, text]);
        feedEvents.emit("commentary", matchId, ball.seq, text);
      }
    } catch (err) {
      console.error("[commentary] could not write lines", err);
    } finally {
      busy = false;
    }
  }

  return { add, flush };
}

/** Listens for new balls and writes their lines every few seconds. Returns a stop function. */
export function startCommentary(): () => void {
  const commentator = createCommentator();
  feedEvents.on("ball", commentator.add);
  const timer = setInterval(() => void commentator.flush(), config.commentaryIntervalMs);
  return () => {
    clearInterval(timer);
    feedEvents.off("ball", commentator.add);
  };
}
