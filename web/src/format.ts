import type { Ball, Scoreboard } from "./types";

/** The short chip for one ball: "0", "4", "W", "wd", "nb+2", "1lb"... (same as the scoreboard's "this over"). */
export function ballLabel(b: Pick<Ball, "isWicket" | "extraType" | "extras" | "runsBat">): string {
  if (b.isWicket) return "W";
  switch (b.extraType) {
    case "wide":
      return b.extras > 1 ? `${b.extras}wd` : "wd";
    case "no_ball":
      return b.runsBat > 0 ? `nb+${b.runsBat}` : "nb";
    case "bye":
      return `${b.extras}b`;
    case "leg_bye":
      return `${b.extras}lb`;
    default:
      return String(b.runsBat);
  }
}

export type BallTone = "wicket" | "six" | "four" | "extra" | "dot" | "run";

export function ballTone(label: string): BallTone {
  if (label === "W") return "wicket";
  if (label === "6") return "six";
  if (label === "4") return "four";
  if (label === "0") return "dot";
  return /^\d+$/.test(label) ? "run" : "extra";
}

/** "3.4" = over 3 (0-based), ball 4. */
export function overBall(b: Pick<Ball, "over" | "ball">): string {
  return `${b.over}.${b.ball}`;
}

const runsText = (n: number) => (n === 1 ? "1 run" : `${n} runs`);

/** What happened, in plain words, built only from the ball's own data. */
export function describeBall(b: Ball): string {
  const who = `${b.bowler} to ${b.striker}`;
  if (b.isWicket) {
    const kind = b.wicketKind ? b.wicketKind.replace(/_/g, " ") : "out";
    const name = b.dismissed ?? b.striker;
    return `${who}, OUT! ${name} ${kind}${b.runs > 0 ? `, ${runsText(b.runs)}` : ""}`;
  }
  switch (b.extraType) {
    case "wide":
      return `${who}, wide${b.extras > 1 ? `, ${runsText(b.extras)}` : ""}`;
    case "no_ball":
      return `${who}, no-ball${b.runsBat > 0 ? ` and ${runsText(b.runsBat)} off the bat` : ""}`;
    case "bye":
      return `${who}, ${runsText(b.extras)}, byes`;
    case "leg_bye":
      return `${who}, ${runsText(b.extras)}, leg byes`;
  }
  if (b.runsBat === 0) return `${who}, no run`;
  if (b.runsBat === 4) return `${who}, FOUR`;
  if (b.runsBat === 6) return `${who}, SIX`;
  return `${who}, ${runsText(b.runsBat)}`;
}

export interface OverLabels {
  /** "This over" while an over is being bowled, "Last over" once its six legal balls are done. */
  strip: "This over" | "Last over";
  /** "Next bowler" between overs: the scoreboard already names who bowls the coming over. */
  bowler: "Bowling" | "Next bowler";
}

/**
 * Between overs the scoreboard shows the finished over's balls next to the
 * bowler of the coming over. These labels say so, instead of "This over" and "Bowling".
 */
export function overLabels(sb: Pick<Scoreboard, "legalBalls" | "inningsComplete" | "result">): OverLabels {
  const overDone = sb.legalBalls > 0 && sb.legalBalls % 6 === 0;
  const moreToCome = !sb.inningsComplete && !sb.result;
  return {
    strip: overDone ? "Last over" : "This over",
    bowler: overDone && moreToCome ? "Next bowler" : "Bowling",
  };
}

/** "3 of 20 overs", "3.2 of 20 overs": the words under the innings bar. */
export function oversProgress(overs: string, oversPerInnings: number): string {
  return `${overs.replace(/\.0$/, "")} of ${oversPerInnings} overs`;
}
