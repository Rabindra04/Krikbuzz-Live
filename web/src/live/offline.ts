import type { Ball, Scoreboard } from "../types";

/** The last scorecard seen, kept on this phone for when there is no network. */
export interface SavedMatch {
  scoreboard: Scoreboard;
  balls: Ball[];
  savedAt: number;
}

const KEPT_BALLS = 36;
const key = (matchId: string) => `krikbuzz.match.${matchId}`;

export function saveMatch(matchId: string, scoreboard: Scoreboard, balls: Ball[], now = Date.now()): void {
  try {
    const saved: SavedMatch = { scoreboard, balls: balls.slice(-KEPT_BALLS), savedAt: now };
    localStorage.setItem(key(matchId), JSON.stringify(saved));
  } catch {
    // Storage full or blocked: there is just no offline copy.
  }
}

export function readMatch(matchId: string): SavedMatch | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key(matchId)) ?? "null") as SavedMatch | null;
    return saved && saved.scoreboard?.matchId === matchId && Array.isArray(saved.balls) ? saved : null;
  } catch {
    return null;
  }
}
