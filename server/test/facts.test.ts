import { describe, expect, it } from "vitest";
import { isSafeLine, templateLine } from "../src/commentary/lines.js";
import { onlyKnownNumbers } from "../src/facts.js";
import type { Ball } from "../src/feed/balls.js";

const ball = (o: Partial<Ball> = {}) =>
  ({ striker: "Rohan Kulkarni", bowler: "Naveen Raj", dismissed: null, runs: 0, runsBat: 0, extras: 0,
     extraType: null, isWicket: false, wicketKind: null, ...o }) as Ball;

describe("commentary facts", () => {
  it("rejects claims a dot ball does not show", () => {
    for (const line of [
      "SIX! Kulkarni smashes it into the crowd",
      "OUT! Kulkarni is clean bowled",
      "Kulkarni brings up his fifty",
      "Virat Kohli drives it for four",
      "Lovely shot by Kohli",
      "Three runs there",
    ]) expect(isSafeLine(line, ball()), line).toBe(false);
    expect(isSafeLine("Well bowled, Raj keeps Kulkarni quiet.", ball())).toBe(true);
  });

  it("allows true claims", () => {
    expect(isSafeLine("SIX! Kulkarni goes big.", ball({ runs: 6, runsBat: 6 }))).toBe(true);
    expect(isSafeLine("OUT! Raj gets Kulkarni.", ball({ isWicket: true, dismissed: "Rohan Kulkarni" }))).toBe(true);
  });

  it("its own plain lines pass the check", () => {
    const balls = [0, 1, 2, 3, 4, 6].map((n) => ball({ runs: n, runsBat: n }));
    balls.push(ball({ isWicket: true, wicketKind: "run_out", dismissed: "Rohan Kulkarni" }));
    balls.push(ball({ extraType: "leg_bye", extras: 2, runs: 2 }));
    for (const b of balls) expect(isSafeLine(templateLine(b), b), templateLine(b)).toBe(true);
  });
});

describe("ask and summary facts", () => {
  const facts = {
    current: { battingTeam: "Mumbai Mavericks", runs: 57, wickets: 2 },
    batters: [{ name: "Rohan Kulkarni", runs: 31 }, { name: "Ishaan Mehta", runs: 18 }],
  };

  it("does not let one player have another figure", () => {
    expect(onlyKnownNumbers("Rohan Kulkarni has 31 runs.", facts)).toBe(true);
    expect(onlyKnownNumbers("Ishaan Mehta has 31 runs.", facts)).toBe(false);
    expect(onlyKnownNumbers("Mehta has 57 runs.", facts)).toBe(false);
  });

  it("allows team figures, and rejects invented ones", () => {
    expect(onlyKnownNumbers("Mumbai Mavericks are 57 for 2. Kulkarni has 31.", facts)).toBe(true);
    expect(onlyKnownNumbers("Kulkarni has 31 of Mumbai Mavericks' 57.", facts)).toBe(true);
    expect(onlyKnownNumbers("They have 99 runs.", facts)).toBe(false);
  });
});
