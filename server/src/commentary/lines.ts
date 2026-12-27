import type { Ball } from "../feed/balls.js";

/** The only facts about a ball that commentary may use. */
export function ballFacts(b: Ball) {
  return {
    seq: b.seq, striker: b.striker, bowler: b.bowler, runsBat: b.runsBat, extras: b.extras,
    extraType: b.extraType, totalRuns: b.runs, isWicket: b.isWicket, wicketKind: b.wicketKind,
    dismissed: b.dismissed,
  };
}

/** A plain line built from the ball, used when the AI cannot give a good one. */
export function templateLine(b: Ball): string {
  const who = `${b.bowler} to ${b.striker}`;
  if (b.isWicket) return `${who}, OUT! ${b.dismissed ?? b.striker} is gone (${b.wicketKind ?? "wicket"}).`;
  if (b.extraType) return `${who}, ${b.extraType.replace(/_/g, " ")}, ${b.runs} to the total.`;
  if (b.runsBat === 6) return `${who}, SIX! That has cleared the rope.`;
  if (b.runsBat === 4) return `${who}, FOUR! Racing away to the boundary.`;
  if (b.runsBat === 0) return `${who}, no run.`;
  return `${who}, ${b.runsBat} run${b.runsBat === 1 ? "" : "s"}.`;
}

/** One line, not too long, and no figure that is not in this ball. */
export function isSafeLine(line: unknown, b: Ball): line is string {
  if (typeof line !== "string" || !line.trim() || line.length > 160 || line.includes("\n")) return false;
  const allowed = new Set([b.runs, b.runsBat, b.extras]);
  return (line.match(/\d+/g) ?? []).every((n) => allowed.has(Number(n)));
}
