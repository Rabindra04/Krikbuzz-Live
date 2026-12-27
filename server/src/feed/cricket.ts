// The rules of cricket scoring, with no database and no clock in here.
// Everything in this file is a plain calculation, which makes it easy to test.

export type ExtraType = "wide" | "no_ball" | "bye" | "leg_bye";
export type WicketKind = "bowled" | "caught" | "lbw" | "run out" | "stumped";

/** One delivery, as far as scoring is concerned. */
export interface Delivery {
  /** 0-based over number: the first over is over 0. */
  over: number;
  /** 1..6. A wide or no-ball repeats the number of the ball it replaces. */
  ball: number;
  /** false for wides and no-balls: they do not count towards the over. */
  isLegal: boolean;
  striker: string;
  nonStriker: string;
  bowler: string;
  runsBat: number;
  extras: number;
  extraType: ExtraType | null;
  isWicket: boolean;
  wicketKind: string | null;
  dismissed: string | null;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  runs: number;
  wickets: number;
}

export interface InningsSummary {
  runs: number;
  wickets: number;
  /** Legal balls only: wides and no-balls are not counted. */
  legalBalls: number;
  batters: Map<string, BatterStats>;
  bowlers: Map<string, BowlerStats>;
}

/** 20 legal balls -> "3.2" (3 overs and 2 balls). */
export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

/** Runs per over, from legal balls only, rounded to 2 decimals. 0 before the first legal ball. */
export function runRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Math.round(((runs * 6) / legalBalls) * 100) / 100;
}

export function totalRuns(d: Pick<Delivery, "runsBat" | "extras">): number {
  return d.runsBat + d.extras;
}

/** Adds up an innings from its deliveries. */
export function summarize(deliveries: readonly Delivery[]): InningsSummary {
  const batters = new Map<string, BatterStats>();
  const bowlers = new Map<string, BowlerStats>();
  const batter = (name: string) => {
    let b = batters.get(name);
    if (!b) batters.set(name, (b = { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false }));
    return b;
  };
  const bowlerOf = (name: string) => {
    let b = bowlers.get(name);
    if (!b) bowlers.set(name, (b = { name, legalBalls: 0, runs: 0, wickets: 0 }));
    return b;
  };

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  for (const d of deliveries) {
    runs += totalRuns(d);
    if (d.isLegal) legalBalls += 1;

    const striker = batter(d.striker);
    batter(d.nonStriker);
    striker.runs += d.runsBat;
    if (d.extraType !== "wide") striker.balls += 1; // a wide is not a ball faced
    if (d.runsBat === 4) striker.fours += 1;
    if (d.runsBat === 6) striker.sixes += 1;

    const bowler = bowlerOf(d.bowler);
    if (d.isLegal) bowler.legalBalls += 1;
    // Byes and leg byes are not charged to the bowler.
    bowler.runs += d.runsBat + (d.extraType === "wide" || d.extraType === "no_ball" ? d.extras : 0);

    if (d.isWicket) {
      wickets += 1;
      batter(d.dismissed ?? d.striker).out = true;
      if (d.wicketKind !== "run out") bowler.wickets += 1;
    }
  }
  return { runs, wickets, legalBalls, batters, bowlers };
}

/** An innings ends when the overs run out, the side is all out, or the chase is won. */
export function isInningsOver(
  score: { runs: number; wickets: number; legalBalls: number },
  oversPerInnings: number,
  lineupSize: number,
  target: number | null,
): boolean {
  if (score.legalBalls >= oversPerInnings * 6) return true;
  if (score.wickets >= lineupSize - 1) return true;
  if (target !== null && score.runs >= target) return true;
  return false;
}

export interface Positions {
  over: number;
  ball: number;
  striker: string;
  nonStriker: string;
  bowler: string;
}

/**
 * Who faces and who bowls the NEXT ball, worked out from the last ball of the
 * innings and the score after it.
 */
export function nextPositions(
  last: Delivery | undefined,
  after: { wickets: number; legalBalls: number },
  batting: readonly string[],
  bowling: readonly string[],
): Positions {
  const attack = bowling.slice(-5);
  const over = Math.floor(after.legalBalls / 6);
  const ball = (after.legalBalls % 6) + 1;
  // Bowlers take turns, so nobody bowls two overs in a row.
  const bowler = attack[over % attack.length]!;

  if (!last) return { over, ball, striker: batting[0]!, nonStriker: batting[1]!, bowler };

  let striker = last.striker;
  let nonStriker = last.nonStriker;

  // Runs the batters actually ran. An odd number means they swapped ends.
  let ran = last.runsBat;
  if (last.extraType === "bye" || last.extraType === "leg_bye") ran = last.extras;
  else if (last.extraType === "wide") ran = last.extras - 1;
  if (ran % 2 === 1) [striker, nonStriker] = [nonStriker, striker];

  if (last.isWicket) {
    // The next batter in the order takes the place of the one who is out.
    const incoming = batting[Math.min(after.wickets + 1, batting.length - 1)]!;
    if ((last.dismissed ?? last.striker) === striker) striker = incoming;
    else nonStriker = incoming;
  }

  // End of the over: the batters stay where they are, the bowling switches ends.
  if (last.isLegal && after.legalBalls > 0 && after.legalBalls % 6 === 0) {
    [striker, nonStriker] = [nonStriker, striker];
  }
  return { over, ball, striker, nonStriker, bowler };
}

export type Rng = () => number;

/** A small repeatable random generator, so tests can replay the same match. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: Rng, options: readonly (readonly [T, number])[]): T {
  const total = options.reduce((sum, [, weight]) => sum + weight, 0);
  let r = rng() * total;
  for (const [value, weight] of options) {
    r -= weight;
    if (r < 0) return value;
  }
  return options[options.length - 1]![0];
}

/** Makes up what happens on the next ball, with roughly T20-like chances. */
export function generateDelivery(pos: Positions, rng: Rng = Math.random): Delivery {
  const base: Delivery = {
    over: pos.over,
    ball: pos.ball,
    isLegal: true,
    striker: pos.striker,
    nonStriker: pos.nonStriker,
    bowler: pos.bowler,
    runsBat: 0,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketKind: null,
    dismissed: null,
  };
  const kind = pick(rng, [
    ["wide", 3.5],
    ["no_ball", 1],
    ["bye", 1],
    ["leg_bye", 1.5],
    ["wicket", 5],
    ["runs", 88],
  ] as const);

  switch (kind) {
    case "wide":
      return { ...base, isLegal: false, extras: 1, extraType: "wide" };
    case "no_ball":
      return {
        ...base,
        isLegal: false,
        extras: 1,
        extraType: "no_ball",
        runsBat: pick(rng, [[0, 4], [1, 3], [4, 2], [6, 1]] as const),
      };
    case "bye":
    case "leg_bye":
      return { ...base, extras: pick(rng, [[1, 8], [2, 1], [4, 1]] as const), extraType: kind };
    case "wicket":
      return {
        ...base,
        isWicket: true,
        dismissed: pos.striker,
        wicketKind: pick<WicketKind>(rng, [
          ["caught", 55],
          ["bowled", 20],
          ["lbw", 12],
          ["run out", 8],
          ["stumped", 5],
        ]),
      };
    default:
      return {
        ...base,
        runsBat: pick(rng, [[0, 36], [1, 36], [2, 8], [3, 1], [4, 13], [6, 6]] as const),
      };
  }
}
