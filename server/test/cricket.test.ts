import { describe, expect, it } from "vitest";
import {
  formatOvers,
  generateDelivery,
  isInningsOver,
  nextPositions,
  runRate,
  seededRng,
  summarize,
  type Delivery,
} from "../src/feed/cricket.js";

function ball(over: Partial<Delivery> = {}): Delivery {
  return {
    over: 0,
    ball: 1,
    isLegal: true,
    striker: "A",
    nonStriker: "B",
    bowler: "X",
    runsBat: 0,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketKind: null,
    dismissed: null,
    ...over,
  };
}

const BAT = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"];
const BOWL = ["p1", "p2", "p3", "p4", "p5", "p6", "X1", "X2", "X3", "X4", "X5"];

describe("overs and run rate", () => {
  it("writes overs as overs.balls from legal balls only", () => {
    expect(formatOvers(0)).toBe("0.0");
    expect(formatOvers(5)).toBe("0.5");
    expect(formatOvers(6)).toBe("1.0");
    expect(formatOvers(20)).toBe("3.2");
    expect(formatOvers(120)).toBe("20.0");
  });

  it("run rate is runs per over, 2 decimals, 0 before the first legal ball", () => {
    expect(runRate(0, 0)).toBe(0);
    expect(runRate(5, 0)).toBe(0); // only wides so far
    expect(runRate(36, 24)).toBe(9);
    expect(runRate(50, 20)).toBe(15);
    expect(runRate(47, 32)).toBe(8.81);
  });
});

describe("summarize", () => {
  it("counts runs, wickets and legal balls: wides and no-balls add runs but not balls", () => {
    const s = summarize([
      ball({ runsBat: 4 }),
      ball({ isLegal: false, extras: 1, extraType: "wide" }),
      ball({ isLegal: false, extras: 1, extraType: "no_ball", runsBat: 6 }),
      ball({ extras: 2, extraType: "leg_bye" }),
      ball({ isWicket: true, wicketKind: "bowled", dismissed: "A" }),
      ball({ striker: "C", runsBat: 1 }),
    ]);
    expect(s.runs).toBe(4 + 1 + 7 + 2 + 0 + 1);
    expect(s.wickets).toBe(1);
    expect(s.legalBalls).toBe(4);
    expect(formatOvers(s.legalBalls)).toBe("0.4");

    // Batter A: 4 + 6 off the bat, faced every ball except the wide.
    expect(s.batters.get("A")).toMatchObject({ runs: 10, balls: 4, fours: 1, sixes: 1, out: true });
    // Bowler: charged for bat runs, the wide and the no-ball, not for the leg byes.
    expect(s.bowlers.get("X")).toMatchObject({ runs: 4 + 1 + 7 + 1, legalBalls: 4, wickets: 1 });
  });

  it("does not give the bowler a run out", () => {
    const s = summarize([ball({ isWicket: true, wicketKind: "run out", dismissed: "A" })]);
    expect(s.wickets).toBe(1);
    expect(s.bowlers.get("X")!.wickets).toBe(0);
  });
});

describe("when an innings ends", () => {
  it("ends on overs, all out, or the target being reached", () => {
    expect(isInningsOver({ runs: 10, wickets: 2, legalBalls: 11 }, 2, 11, null)).toBe(false);
    expect(isInningsOver({ runs: 10, wickets: 2, legalBalls: 12 }, 2, 11, null)).toBe(true);
    expect(isInningsOver({ runs: 10, wickets: 10, legalBalls: 5 }, 2, 11, null)).toBe(true);
    expect(isInningsOver({ runs: 10, wickets: 9, legalBalls: 5 }, 2, 11, null)).toBe(false);
    expect(isInningsOver({ runs: 10, wickets: 0, legalBalls: 5 }, 2, 11, 11)).toBe(false);
    expect(isInningsOver({ runs: 11, wickets: 0, legalBalls: 5 }, 2, 11, 11)).toBe(true);
  });
});

describe("who faces the next ball", () => {
  it("starts with the openers and the first bowler", () => {
    expect(nextPositions(undefined, { wickets: 0, legalBalls: 0 }, BAT, BOWL)).toEqual({
      over: 0,
      ball: 1,
      striker: "A",
      nonStriker: "B",
      bowler: "X1",
    });
  });

  it("swaps the batters on odd runs and keeps them on even runs", () => {
    const one = nextPositions(ball({ runsBat: 1 }), { wickets: 0, legalBalls: 1 }, BAT, BOWL);
    expect([one.striker, one.nonStriker, one.ball]).toEqual(["B", "A", 2]);
    const four = nextPositions(ball({ runsBat: 4 }), { wickets: 0, legalBalls: 1 }, BAT, BOWL);
    expect([four.striker, four.nonStriker]).toEqual(["A", "B"]);
  });

  it("repeats the ball number after a wide", () => {
    const wide = ball({ isLegal: false, extras: 1, extraType: "wide", ball: 3 });
    const next = nextPositions(wide, { wickets: 0, legalBalls: 2 }, BAT, BOWL);
    expect(next.ball).toBe(3);
    expect(next.striker).toBe("A");
  });

  it("brings in the next batter after a wicket", () => {
    const out = ball({ isWicket: true, wicketKind: "caught", dismissed: "A" });
    const next = nextPositions(out, { wickets: 1, legalBalls: 1 }, BAT, BOWL);
    expect([next.striker, next.nonStriker]).toEqual(["C", "B"]);
  });

  it("changes ends and bowler at the end of an over", () => {
    const sixth = ball({ ball: 6, runsBat: 0 });
    const next = nextPositions(sixth, { wickets: 0, legalBalls: 6 }, BAT, BOWL);
    expect(next).toEqual({ over: 1, ball: 1, striker: "B", nonStriker: "A", bowler: "X2" });
  });
});

describe("generated deliveries", () => {
  it("are always valid cricket", () => {
    const rng = seededRng(7);
    const pos = { over: 3, ball: 2, striker: "A", nonStriker: "B", bowler: "X1" };
    const seen = new Set<string>();
    for (let i = 0; i < 3000; i++) {
      const d = generateDelivery(pos, rng);
      seen.add(d.isWicket ? "wicket" : (d.extraType ?? `runs${d.runsBat}`));
      expect(d.isLegal).toBe(d.extraType !== "wide" && d.extraType !== "no_ball");
      expect(d.extraType === null).toBe(d.extras === 0);
      expect([0, 1, 2, 3, 4, 6]).toContain(d.runsBat);
      if (d.isWicket) expect(d.dismissed).toBe("A");
      else expect(d.wicketKind).toBeNull();
    }
    for (const kind of ["wicket", "wide", "no_ball", "bye", "leg_bye", "runs0", "runs4", "runs6"]) {
      expect(seen, kind).toContain(kind);
    }
  });

  it("the same seed replays the same balls", () => {
    const pos = { over: 0, ball: 1, striker: "A", nonStriker: "B", bowler: "X1" };
    const a = seededRng(42);
    const b = seededRng(42);
    for (let i = 0; i < 50; i++) expect(generateDelivery(pos, a)).toEqual(generateDelivery(pos, b));
  });
});
