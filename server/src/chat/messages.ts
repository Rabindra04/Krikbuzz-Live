import { pool, query } from "../db/pool.js";
import { chatEvents } from "./events.js";

export const LIMIT = 5;
export const WINDOW_SECONDS = 10;
const HISTORY = 50;

interface Row {
  id: number;
  match_id: string;
  user_id: string;
  name: string;
  text: string;
  created_at: Date;
}

/** A message as clients receive it, over HTTP and over the WebSocket. */
function toMessage(row: Row) {
  return {
    type: "chat" as const,
    id: row.id,
    matchId: row.match_id,
    userId: row.user_id,
    name: row.name,
    text: row.text,
    createdAt: row.created_at.toISOString(),
  };
}
export type ChatMessage = ReturnType<typeof toMessage>;

/**
 * Counts this attempt against the fan's limit (5 in any 10 seconds).
 * Returns 0 if it may go ahead, otherwise the seconds to wait.
 */
export async function takeChatSlot(userId: string): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // One at a time per fan, so ten messages sent together cannot all slip through.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 7))", [userId]);
    await client.query(
      "DELETE FROM chat_attempts WHERE user_id = $1 AND at <= clock_timestamp() - make_interval(secs => $2)",
      [userId, WINDOW_SECONDS],
    );
    const { used, wait } = (
      await client.query<{ used: number; wait: number }>(
        `SELECT count(*)::int AS used,
                COALESCE(ceil($2 - extract(epoch FROM clock_timestamp() - min(at))), 0)::int AS wait
         FROM chat_attempts WHERE user_id = $1`,
        [userId, WINDOW_SECONDS],
      )
    ).rows[0]!;
    if (used < LIMIT) await client.query("INSERT INTO chat_attempts (user_id) VALUES ($1)", [userId]);
    await client.query("COMMIT");
    return used < LIMIT ? 0 : Math.max(1, wait);
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function saveMessage(matchId: string, userId: string, text: string): Promise<ChatMessage> {
  const rows = await query<Row>(
    `WITH saved AS (
       INSERT INTO chat_messages (match_id, user_id, text) VALUES ($1, $2, $3) RETURNING *
     )
     SELECT saved.*, users.name FROM saved JOIN users ON users.id = saved.user_id`,
    [matchId, userId, text],
  );
  const message = toMessage(rows[0]!);
  chatEvents.emit("message", message);
  return message;
}

/** The latest messages of a match, oldest first. */
export async function recentMessages(matchId: string): Promise<ChatMessage[]> {
  const rows = await query<Row>(
    `SELECT c.*, u.name FROM chat_messages c JOIN users u ON u.id = c.user_id
     WHERE c.match_id = $1 ORDER BY c.id DESC LIMIT $2`,
    [matchId, HISTORY],
  );
  return rows.reverse().map(toMessage);
}
