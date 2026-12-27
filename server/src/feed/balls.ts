import type pg from "pg";
import { config } from "../config.js";
import { pool, query } from "../db/pool.js";
import { HttpError } from "../middleware/error.js";
import { settleOver } from "../predict/settle.js";
import {
  formatOvers,
  generateDelivery,
  isInningsOver,
  nextPositions,
  runRate,
  type Delivery,
  type ExtraType,
  type Rng,
} from "./cricket.js";
import { feedEvents } from "./events.js";

export interface BallRow {
  id: number;
  match_id: string;
  seq: number;
  game: number;
  innings: number;
  over_no: number;
  ball_no: number;
  is_legal: boolean;
  batting_team: string;
  bowling_team: string | null;
  striker: string;
  non_striker: string;
  bowler: string;
  runs_bat: number;
  extras: number;
  extra_type: ExtraType | null;
  is_wicket: boolean;
  wicket_kind: string | null;
  dismissed: string | null;
  commentary: string | null;
  created_at: Date;
  score_runs: number;
  score_wickets: number;
  score_legal_balls: number;
}

export interface MatchRow {
  id: string;
  title: string;
  team_a: string;
  team_b: string;
  venue: string | null;
  overs_per_innings: number;
  status: "scheduled" | "live" | "finished";
  is_demo: boolean;
  created_at: Date;
  lineup_a: string[] | null;
  lineup_b: string[] | null;
}

/** The ball exactly as clients receive it, over HTTP and over the WebSocket. */
export function toBall(row: BallRow) {
  return {
    type: "ball" as const,
    matchId: row.match_id,
    seq: row.seq,
    game: row.game,
    innings: row.innings,
    over: row.over_no,
    ball: row.ball_no,
    isLegal: row.is_legal,
    battingTeam: row.batting_team,
    bowlingTeam: row.bowling_team,
    striker: row.striker,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    runsBat: row.runs_bat,
    extras: row.extras,
    extraType: row.extra_type,
    runs: row.runs_bat + row.extras,
    isWicket: row.is_wicket,
    wicketKind: row.wicket_kind,
    dismissed: row.dismissed,
    commentary: row.commentary,
    // The innings score right after this ball.
    score: {
      runs: row.score_runs,
      wickets: row.score_wickets,
      overs: formatOvers(row.score_legal_balls),
      legalBalls: row.score_legal_balls,
      runRate: runRate(row.score_runs, row.score_legal_balls),
    },
    createdAt: row.created_at.toISOString(),
  };
}
export type Ball = ReturnType<typeof toBall>;

export function toDelivery(row: BallRow): Delivery {
  return {
    over: row.over_no,
    ball: row.ball_no,
    isLegal: row.is_legal,
    striker: row.striker,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    runsBat: row.runs_bat,
    extras: row.extras,
    extraType: row.extra_type,
    isWicket: row.is_wicket,
    wicketKind: row.wicket_kind,
    dismissed: row.dismissed,
  };
}

export async function getMatch(matchId: string): Promise<MatchRow> {
  const rows = await query<MatchRow>("SELECT * FROM matches WHERE id = $1", [matchId]);
  if (!rows[0]) throw new HttpError(404, "Match not found");
  return rows[0];
}

/** Every stored ball after `since`, oldest first. */
export async function ballsSince(matchId: string, since: number): Promise<Ball[]> {
  const rows = await query<BallRow>(
    "SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC",
    [matchId, since],
  );
  return rows.map(toBall);
}

function isLineup(value: unknown): value is string[] {
  return Array.isArray(value) && value.length >= 6 && value.every((v) => typeof v === "string");
}

/** Game 1 has team A batting first, game 2 team B, and so on. Innings 2 is the other side. */
export function sidesFor(match: MatchRow, game: number, innings: number) {
  const aBatsFirst = game % 2 === 1;
  const aBats = innings === 1 ? aBatsFirst : !aBatsFirst;
  const a = { team: match.team_a, lineup: match.lineup_a ?? [] };
  const b = { team: match.team_b, lineup: match.lineup_b ?? [] };
  return aBats ? { batting: a, bowling: b } : { batting: b, bowling: a };
}

export interface AppendOptions {
  /** Skip (return null) if the last ball is newer than this. Lets several servers share one match. */
  minGapMs?: number;
  /** Where the randomness comes from. Tests pass a repeatable one. */
  rng?: Rng;
  /** How many finished games to keep in the database (the demo match loops forever). */
  keepGames?: number;
}

/**
 * Plays the next ball of a match and stores it.
 *
 * The whole step runs in one database transaction that first locks the match
 * row. So even if two servers (or two admins) call this at the same moment,
 * balls are created one after another: "seq" goes up by exactly one each time,
 * with no gaps and no duplicates, and the saved score always matches the balls.
 */
export async function appendNextBall(matchId: string, options: AppendOptions = {}): Promise<Ball | null> {
  const { minGapMs = 0, rng = Math.random, keepGames = config.simKeepGames } = options;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const match = (
      await client.query<MatchRow>("SELECT * FROM matches WHERE id = $1 FOR UPDATE", [matchId])
    ).rows[0];
    if (!match) throw new HttpError(404, "Match not found");
    if (!isLineup(match.lineup_a) || !isLineup(match.lineup_b)) {
      throw new HttpError(409, "This match has no team line-ups, so it cannot be simulated", "no_lineups");
    }

    const last = (
      await client.query<BallRow & { age_ms: number }>(
        `SELECT *, extract(epoch FROM clock_timestamp() - created_at) * 1000 AS age_ms
         FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1`,
        [matchId],
      )
    ).rows[0];
    if (last && minGapMs > 0 && Number(last.age_ms) < minGapMs) {
      await client.query("ROLLBACK");
      return null;
    }

    let game = last?.game ?? 1;
    let innings = last?.innings ?? 1;
    let previous = last;
    let score = {
      runs: last?.score_runs ?? 0,
      wickets: last?.score_wickets ?? 0,
      legalBalls: last?.score_legal_balls ?? 0,
    };
    let target = innings === 2 ? await firstInningsTarget(client, matchId, game) : null;

    // If the last ball finished the innings, move on to the next innings or the next game.
    if (last) {
      const size = sidesFor(match, game, innings).batting.lineup.length;
      if (isInningsOver(score, match.overs_per_innings, size, target)) {
        if (innings === 1) {
          innings = 2;
          target = last.score_runs + 1;
        } else {
          game += 1;
          innings = 1;
          target = null;
          await client.query("DELETE FROM balls WHERE match_id = $1 AND game <= $2", [
            matchId,
            game - Math.max(1, keepGames),
          ]);
        }
        previous = undefined;
        score = { runs: 0, wickets: 0, legalBalls: 0 };
      }
    }

    const { batting, bowling } = sidesFor(match, game, innings);
    const positions = nextPositions(
      previous ? toDelivery(previous) : undefined,
      score,
      batting.lineup,
      bowling.lineup,
    );
    const d = generateDelivery(positions, rng);

    const inserted = await client.query<BallRow>(
      `INSERT INTO balls (match_id, seq, game, innings, over_no, ball_no, is_legal,
         batting_team, bowling_team, striker, non_striker, bowler, runs_bat, extras, extra_type,
         is_wicket, wicket_kind, dismissed, score_runs, score_wickets, score_legal_balls, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
         clock_timestamp())
       RETURNING *`,
      [
        matchId,
        (last?.seq ?? 0) + 1,
        game,
        innings,
        d.over,
        d.ball,
        d.isLegal,
        batting.team,
        bowling.team,
        d.striker,
        d.nonStriker,
        d.bowler,
        d.runsBat,
        d.extras,
        d.extraType,
        d.isWicket,
        d.wicketKind,
        d.dismissed,
        score.runs + d.runsBat + d.extras,
        score.wickets + (d.isWicket ? 1 : 0),
        score.legalBalls + (d.isLegal ? 1 : 0),
      ],
    );
    // If this ball finished an over (or the innings), score the predictions for it.
    const after = inserted.rows[0]!;
    const inningsEnded = isInningsOver(
      { runs: after.score_runs, wickets: after.score_wickets, legalBalls: after.score_legal_balls },
      match.overs_per_innings,
      batting.lineup.length,
      target,
    );
    if (inningsEnded || (d.isLegal && after.score_legal_balls % 6 === 0)) {
      await settleOver(client, { matchId, game, innings, over: d.over }, inningsEnded);
    }

    await client.query("COMMIT");
    const ball = toBall(inserted.rows[0]!);
    feedEvents.emit("ball", matchId, ball.seq); // only after the ball is safely stored
    return ball;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Runs needed to win the second innings: the first innings total plus one. */
export async function firstInningsTarget(
  db: pg.PoolClient | pg.Pool,
  matchId: string,
  game: number,
): Promise<number | null> {
  const row = (
    await db.query<{ score_runs: number }>(
      `SELECT score_runs FROM balls
       WHERE match_id = $1 AND game = $2 AND innings = 1 ORDER BY seq DESC LIMIT 1`,
      [matchId, game],
    )
  ).rows[0];
  return row ? row.score_runs + 1 : null;
}
