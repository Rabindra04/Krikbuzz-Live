import { describe, expect, it } from "vitest";
import { addBalls, emptyFeed, liveScore, MAX_FEED_BALLS } from "../src/live/feed";
import { makeBall, makeScoreboard } from "./helpers";

describe("addBalls", () => {
  it("keeps balls in seq order and remembers the last seq", () => {
    const feed = addBalls(emptyFeed, [makeBall(3), makeBall(1), makeBall(2)]);
    expect(feed.balls.map((b) => b.seq)).toEqual([1, 2, 3]);
    expect(feed.lastSeq).toBe(3);
  });

  it("never shows a ball twice", () => {
    let feed = addBalls(emptyFeed, [makeBall(1), makeBall(2)]);
    feed = addBalls(feed, [makeBall(2), makeBall(3), makeBall(3)]);
    expect(feed.balls.map((b) => b.seq)).toEqual([1, 2, 3]);
  });

  it("ignores balls that are older than what it already has", () => {
    const feed = addBalls(emptyFeed, [makeBall(5)]);
    expect(addBalls(feed, [makeBall(4)])).toBe(feed);
  });

  it("keeps only the latest balls on screen", () => {
    const many = Array.from({ length: MAX_FEED_BALLS + 30 }, (_, i) => makeBall(i + 1));
    const feed = addBalls(emptyFeed, many);
    expect(feed.balls).toHaveLength(MAX_FEED_BALLS);
    expect(feed.balls[0]!.seq).toBe(31);
    expect(feed.lastSeq).toBe(MAX_FEED_BALLS + 30);
  });
});

describe("liveScore", () => {
  const sb = makeScoreboard({ lastSeq: 12, runs: 12, wickets: 1, overs: "2.0" });

  it("uses the scoreboard when it is up to date", () => {
    expect(liveScore(sb, makeBall(12))).toMatchObject({ runs: 12, wickets: 1, overs: "2.0" });
    expect(liveScore(sb, undefined)).toMatchObject({ runs: 12, wickets: 1 });
  });

  it("uses the newest ball when it is ahead of the scoreboard", () => {
    const ball = makeBall(13, { score: { runs: 18, wickets: 2, overs: "2.1", legalBalls: 13, runRate: 8.31 } });
    expect(liveScore(sb, ball)).toMatchObject({ runs: 18, wickets: 2, overs: "2.1", runRate: 8.31 });
  });

  it("follows the ball into a new innings", () => {
    const ball = makeBall(13, { innings: 2, battingTeam: "Chennai Chargers" });
    expect(liveScore(sb, ball)).toMatchObject({ innings: 2, battingTeam: "Chennai Chargers" });
  });
});
