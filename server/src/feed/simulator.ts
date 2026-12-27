import { query } from "../db/pool.js";
import { appendNextBall } from "./balls.js";

/**
 * Keeps a match alive by playing a new ball every `intervalMs`, forever.
 *
 * It keeps nothing in memory between balls: each ball is worked out from what
 * is stored in the database. So the match carries on after a restart, and when
 * two servers run at once they share the match instead of playing it twice
 * (the second server sees that a ball was just bowled and skips its turn).
 */
export class Simulator {
  private timer: NodeJS.Timeout | undefined;
  private busy = false;

  constructor(
    private readonly matchId: string,
    private readonly intervalMs: number,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private async tick(): Promise<void> {
    if (this.busy) return; // the previous ball is still being saved
    this.busy = true;
    try {
      await appendNextBall(this.matchId, { minGapMs: this.intervalMs * 0.8 });
    } catch (err) {
      // Never let one failed ball stop the match: log it and try again on the next tick.
      console.error(`[simulator] ${this.matchId}: could not play a ball`, err);
    } finally {
      this.busy = false;
    }
  }
}

/** Starts a simulator for every live demo match. Returns a function that stops them all. */
export async function startDemoSimulators(intervalMs: number): Promise<() => void> {
  const matches = await query<{ id: string }>(
    "SELECT id FROM matches WHERE is_demo AND status = 'live' AND lineup_a IS NOT NULL",
  );
  const simulators = matches.map((m) => new Simulator(m.id, intervalMs));
  for (const s of simulators) s.start();
  if (matches.length) {
    console.log(
      `[simulator] playing ${matches.map((m) => m.id).join(", ")}: one ball every ${intervalMs} ms`,
    );
  }
  return () => simulators.forEach((s) => s.stop());
}
