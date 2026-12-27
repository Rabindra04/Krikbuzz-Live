import type pg from "pg";
import { pointsFor } from "./rules.js";

interface Over {
  matchId: string;
  game: number;
  innings: number;
  over: number;
}

/**
 * Scores everyone's prediction for a finished over. Runs inside the same
 * transaction that stores the over's last ball, so it cannot be skipped, and
 * when that ball reaches a phone the points are already saved.
 *
 * An over cut short because the innings ended counts the runs that were scored.
 * Predictions for overs that will now never be bowled are closed without points.
 */
export async function settleOver(db: pg.PoolClient, o: Over, inningsEnded: boolean): Promise<void> {
  const key = [o.matchId, o.game, o.innings, o.over];
  const { runs } = (
    await db.query<{ runs: number }>(
      `SELECT COALESCE(sum(runs_bat + extras), 0)::int AS runs FROM balls
       WHERE match_id = $1 AND game = $2 AND innings = $3 AND over_no = $4`,
      key,
    )
  ).rows[0]!;

  await db.query(
    `UPDATE predictions
     SET runs = $5, scored_at = now(),
         points = CASE bucket WHEN '0-5' THEN $6::int WHEN '6-10' THEN $7::int ELSE $8::int END
     WHERE match_id = $1 AND game = $2 AND innings = $3 AND over_no = $4 AND scored_at IS NULL`,
    [...key, runs, pointsFor("0-5", runs), pointsFor("6-10", runs), pointsFor("11+", runs)],
  );

  if (inningsEnded) {
    await db.query(
      `UPDATE predictions SET scored_at = now()
       WHERE match_id = $1 AND game = $2 AND innings = $3 AND over_no > $4 AND scored_at IS NULL`,
      key,
    );
  }
}
