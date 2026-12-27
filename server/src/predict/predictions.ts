import type pg from "pg";
import { pool, query } from "../db/pool.js";
import { firstInningsTarget, sidesFor, type BallRow, type MatchRow } from "../feed/balls.js";
import { isInningsOver } from "../feed/cricket.js";
import { HttpError } from "../middleware/error.js";
import type { Bucket } from "./rules.js";

export interface OverRef {
  game: number;
  innings: number;
  /** 0-based, like the "over" of a ball. */
  over: number;
}

interface PredictionRow {
  id: string;
  match_id: string;
  game: number;
  innings: number;
  over_no: number;
  bucket: Bucket;
  runs: number | null;
  points: number | null;
  scored_at: Date | null;
}

function toPrediction(row: PredictionRow) {
  return {
    id: row.id,
    matchId: row.match_id,
    game: row.game,
    innings: row.innings,
    over: row.over_no,
    bucket: row.bucket,
    /** "open" = waiting for the over, "scored", or "void" = the over was never bowled. */
    status: !row.scored_at ? ("open" as const) : row.points === null ? ("void" as const) : ("scored" as const),
    runs: row.runs,
    points: row.points,
  };
}

/** The next over that has not started: the only one fans can predict right now. */
export async function nextOver(db: pg.PoolClient | pg.Pool, match: MatchRow): Promise<OverRef> {
  const last = (
    await db.query<BallRow>("SELECT * FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1", [match.id])
  ).rows[0];
  if (!last) return { game: 1, innings: 1, over: 0 };

  const { game, innings } = last;
  const target = innings === 2 ? await firstInningsTarget(db, match.id, game) : null;
  const ended = isInningsOver(
    { runs: last.score_runs, wickets: last.score_wickets, legalBalls: last.score_legal_balls },
    match.overs_per_innings,
    sidesFor(match, game, innings).batting.lineup.length,
    target,
  );
  const following = last.over_no + 1;
  if (!ended && following < match.overs_per_innings) return { game, innings, over: following };
  return innings === 1 ? { game, innings: 2, over: 0 } : { game: game + 1, innings: 1, over: 0 };
}

export async function createPrediction(
  matchId: string,
  userId: string,
  input: { innings: number; over: number; bucket: Bucket },
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // The same lock that storing a ball takes: the over cannot start while we decide.
    const match = (
      await client.query<MatchRow>("SELECT * FROM matches WHERE id = $1 FOR UPDATE", [matchId])
    ).rows[0];
    if (!match) throw new HttpError(404, "Match not found");
    if (match.status === "finished") throw new HttpError(409, "This match is over", "over_locked");
    if (input.over >= match.overs_per_innings) {
      throw new HttpError(400, `over must be from 0 to ${match.overs_per_innings - 1}`, "invalid_input");
    }

    const next = await nextOver(client, match);
    if (input.innings !== next.innings || input.over !== next.over) {
      const later = input.innings > next.innings || (input.innings === next.innings && input.over > next.over);
      throw later
        ? new HttpError(409, "Predictions for this over are not open yet", "not_open")
        : new HttpError(409, "This over has already started, predictions are locked", "over_locked");
    }

    const row = (
      await client.query<PredictionRow>(
        `INSERT INTO predictions (match_id, user_id, game, innings, over_no, bucket)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT ON CONSTRAINT predictions_one_per_over DO NOTHING
         RETURNING *`,
        [matchId, userId, next.game, next.innings, next.over, input.bucket],
      )
    ).rows[0];
    if (!row) throw new HttpError(409, "You already predicted this over", "already_predicted");
    await client.query("COMMIT");
    return toPrediction(row);
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** A fan's latest predictions, newest over first. */
export async function predictionsOf(matchId: string, userId: string, limit = 5) {
  const rows = await query<PredictionRow>(
    `SELECT * FROM predictions WHERE match_id = $1 AND user_id = $2
     ORDER BY game DESC, innings DESC, over_no DESC LIMIT $3`,
    [matchId, userId, limit],
  );
  return rows.map(toPrediction);
}

export interface Standing {
  rank: number;
  userId: string;
  name: string;
  points: number;
  /** Overs where the bucket was right. */
  exact: number;
  /** Overs scored so far. */
  played: number;
}

/** Points over all games of the match. Equal points share a rank. */
export async function leaderboard(matchId: string, userId: string | null, limit = 20) {
  const rows = await query<Standing>(
    `WITH totals AS (
       SELECT p.user_id, u.name,
              COALESCE(sum(p.points), 0)::int AS points,
              (count(*) FILTER (WHERE p.points = 10))::int AS exact,
              count(p.points)::int AS played
       FROM predictions p JOIN users u ON u.id = p.user_id
       WHERE p.match_id = $1
       GROUP BY p.user_id, u.name
     ), ranked AS (
       SELECT *, (rank() OVER (ORDER BY points DESC))::int AS rank FROM totals
     )
     SELECT rank, user_id AS "userId", name, points, exact, played FROM ranked
     ORDER BY rank, exact DESC, lower(name), user_id`,
    [matchId],
  );
  return { leaderboard: rows.slice(0, limit), me: rows.find((r) => r.userId === userId) ?? null };
}
