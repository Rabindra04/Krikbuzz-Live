import { figures } from "../facts.js";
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
  // The feed already shows "bowler to batter, result", so this line words it differently.
  if (b.isWicket) return `Big moment: ${b.dismissed ?? b.striker} has to go (${(b.wicketKind ?? "wicket").replace(/_/g, " ")}).`;
  if (b.extraType) {
    const kind = b.extraType.replace(/_/g, " ");
    return `Extras while ${b.striker} is on strike: ${b.runs} from the ${kind}.`;
  }
  if (b.runsBat === 6) return `${b.striker} clears the rope. What a hit!`;
  if (b.runsBat === 4) return `${b.striker} finds the gap and it races to the rope.`;
  if (b.runsBat === 0) return `${b.bowler} keeps ${b.striker} quiet.`;
  if (b.runsBat === 1) return `${b.striker} nudges it and rotates the strike.`;
  return `Good running: ${b.striker} picks up ${b.runsBat}.`;
}

const MILESTONES = /\b(half[- ]century|century|fifty|hundred|hat[- ]?trick|record|milestone|partnership)\b/i;
const WICKET = /\bOUT\b|\b(wicket|caught|lbw|stumped|run[- ]out|clean bowled|bowled him|dismissed|departs|is out|is gone|has to go)\b/i;

/** Capitalised words, past the first of a sentence, must be names from this ball. */
function namesOnly(line: string, b: Ball): boolean {
  const own = new Set(`${b.striker} ${b.bowler} ${b.dismissed ?? ""}`.split(/\s+/));
  return line.split(/[.!?:]+\s*/).every((sentence) =>
    sentence
      .split(/[^A-Za-z']+/)
      .filter(Boolean)
      .slice(1)
      .every((word) => !/^[A-Z][a-z]/.test(word) || own.has(word.replace(/'s$/, ""))),
  );
}

/** One short line that claims nothing this ball does not show. */
export function isSafeLine(line: unknown, b: Ball): line is string {
  if (typeof line !== "string" || !line.trim() || line.length > 160 || line.includes("\n")) return false;
  const allowed = new Set([b.runs, b.runsBat, b.extras]);
  if (!figures(line).every((n) => allowed.has(n))) return false;
  if (MILESTONES.test(line)) return false;
  if (/\b(six|sixes|maximum)\b/i.test(line) && b.runsBat !== 6) return false;
  if (/\bfour\b/i.test(line) && b.runsBat !== 4 && b.runs !== 4) return false;
  if (/\bboundary\b/i.test(line) && b.runsBat < 4 && b.runs < 4) return false;
  if (!b.isWicket && WICKET.test(line)) return false;
  return namesOnly(line, b);
}
