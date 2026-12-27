import { describe, expect, it } from "vitest";
import { onlyKnownNumbers as ok } from "../src/facts.js";

const facts = {
  batters: [{ name: "A Sharma", runs: 40 }, { name: "B Patil", runs: 12 }],
  bowlers: [{ name: "C Raj", wickets: 2 }],
};

describe("number check", () => {
  it("catches spelled-out and swapped figures", () => {
    expect(ok("C Raj took six wickets.", facts)).toBe(false);
    expect(ok("B Patil made 40, more than A Sharma.", facts)).toBe(false);
    expect(ok("A Sharma made 12 and B Patil made 40.", facts)).toBe(false);
  });
  it("keeps true sentences", () => {
    expect(ok("A Sharma made 40 and B Patil made 12.", facts)).toBe(true);
    expect(ok("40 runs came from A Sharma.", facts)).toBe(true);
    expect(ok("C Raj hit a six.", facts)).toBe(true);
  });
});
