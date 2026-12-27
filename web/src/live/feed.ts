import type { Ball, Scoreboard } from "../types";

/** The phone keeps only the latest balls on screen; older ones stay on the server. */
export const MAX_FEED_BALLS = 120;

export interface Feed {
  /** Oldest first, no repeats. */
  balls: Ball[];
  /** The seq of the newest ball seen. This is what a reconnect sends as `since`. */
  lastSeq: number;
}

export const emptyFeed: Feed = { balls: [], lastSeq: 0 };

/** Adds balls to the feed: only newer ones, in seq order, never one twice. */
export function addBalls(feed: Feed, incoming: Ball[]): Feed {
  const fresh = incoming.filter((b) => b.seq > feed.lastSeq).sort((a, b) => a.seq - b.seq);
  if (!fresh.length) return feed;
  const balls = feed.balls.slice();
  let lastSeq = feed.lastSeq;
  for (const ball of fresh) {
    if (ball.seq <= lastSeq) continue;
    balls.push(ball);
    lastSeq = ball.seq;
  }
  return { balls: balls.slice(-MAX_FEED_BALLS), lastSeq };
}

/** Puts late-arriving commentary on the balls already shown. */
export function addCommentary(feed: Feed, lines: Map<number, string>): Feed {
  let changed = false;
  const balls = feed.balls.map((b) => {
    const text = lines.get(b.seq);
    if (!text || b.commentary === text) return b;
    changed = true;
    return { ...b, commentary: text };
  });
  return changed ? { ...feed, balls } : feed;
}

export interface LiveScore {
  game: number;
  innings: number;
  battingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
}

/**
 * The headline score. A ball arrives over the WebSocket before the full
 * scoreboard is fetched again, so when the newest ball is ahead of the
 * scoreboard, its own score wins. That keeps the headline correct to the ball.
 */
export function liveScore(sb: Scoreboard, newest: Ball | undefined): LiveScore {
  const from = newest && newest.seq > sb.lastSeq ? { ...newest, ...newest.score } : sb;
  return {
    game: from.game,
    innings: from.innings,
    battingTeam: from.battingTeam,
    runs: from.runs,
    wickets: from.wickets,
    overs: from.overs,
    runRate: from.runRate,
  };
}
