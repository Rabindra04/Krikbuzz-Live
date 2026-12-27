import { describe, expect, it } from "vitest";
import { ballLabel, ballTone, describeBall, overBall, overLabels, oversProgress } from "../src/format";
import { makeBall } from "./helpers";

describe("ball labels", () => {
  it("matches the server's labels", () => {
    expect(ballLabel(makeBall(1, { runsBat: 0 }))).toBe("0");
    expect(ballLabel(makeBall(1, { runsBat: 4 }))).toBe("4");
    expect(ballLabel(makeBall(1, { isWicket: true, runsBat: 0 }))).toBe("W");
    expect(ballLabel(makeBall(1, { extraType: "wide", extras: 1, runsBat: 0 }))).toBe("wd");
    expect(ballLabel(makeBall(1, { extraType: "wide", extras: 5, runsBat: 0 }))).toBe("5wd");
    expect(ballLabel(makeBall(1, { extraType: "no_ball", extras: 1, runsBat: 2 }))).toBe("nb+2");
    expect(ballLabel(makeBall(1, { extraType: "leg_bye", extras: 2, runsBat: 0 }))).toBe("2lb");
  });

  it("gives each kind of ball a tone", () => {
    expect(ballTone("W")).toBe("wicket");
    expect(ballTone("6")).toBe("six");
    expect(ballTone("4")).toBe("four");
    expect(ballTone("0")).toBe("dot");
    expect(ballTone("2")).toBe("run");
    expect(ballTone("nb+2")).toBe("extra");
  });

  it("shows over and ball, with overs starting at 0", () => {
    expect(overBall(makeBall(1, { over: 0, ball: 1 }))).toBe("0.1");
    expect(overBall(makeBall(1, { over: 13, ball: 6 }))).toBe("13.6");
  });

  it("describes a ball from its own data", () => {
    expect(describeBall(makeBall(1, { runsBat: 4 }))).toBe("D. Chahar to R. Sharma, FOUR");
    expect(describeBall(makeBall(1, { runsBat: 0 }))).toBe("D. Chahar to R. Sharma, no run");
    expect(describeBall(makeBall(1, { runsBat: 2 }))).toBe("D. Chahar to R. Sharma, 2 runs");
    expect(
      describeBall(makeBall(1, { isWicket: true, runsBat: 0, runs: 0, wicketKind: "run out", dismissed: "S. Yadav" })),
    ).toBe("D. Chahar to R. Sharma, OUT! S. Yadav run out");
    expect(describeBall(makeBall(1, { extraType: "wide", extras: 1, runsBat: 0 }))).toBe(
      "D. Chahar to R. Sharma, wide",
    );
  });
});

describe("between overs", () => {
  const sb = { legalBalls: 18, inningsComplete: false, result: null };

  it("calls the finished over 'Last over' and the coming bowler 'Next bowler'", () => {
    expect(overLabels(sb)).toEqual({ strip: "Last over", bowler: "Next bowler" });
  });

  it("says 'This over' and 'Bowling' while an over is being bowled, and before the first ball", () => {
    expect(overLabels({ ...sb, legalBalls: 19 })).toEqual({ strip: "This over", bowler: "Bowling" });
    expect(overLabels({ ...sb, legalBalls: 0 })).toEqual({ strip: "This over", bowler: "Bowling" });
  });

  it("names no next bowler once the innings is over", () => {
    expect(overLabels({ ...sb, legalBalls: 120, inningsComplete: true })).toEqual({ strip: "Last over", bowler: "Bowling" });
  });

  it("labels the innings bar", () => {
    expect(oversProgress("3.0", 20)).toBe("3 of 20 overs");
    expect(oversProgress("3.2", 20)).toBe("3.2 of 20 overs");
  });
});
