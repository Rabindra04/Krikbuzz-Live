import { describe, expect, it } from "vitest";
import { addCommentary } from "../src/live/feed";
import type { Ball } from "../src/types";

describe("late commentary", () => {
  it("is added to the right ball only", () => {
    const feed = { balls: [{ seq: 1, commentary: null }, { seq: 2, commentary: null }] as Ball[], lastSeq: 2 };
    const next = addCommentary(feed, new Map([[2, "Four!"]]));
    expect(next.balls.map((b) => b.commentary)).toEqual([null, "Four!"]);
    expect(addCommentary(next, new Map([[9, "x"]]))).toBe(next);
  });
});
