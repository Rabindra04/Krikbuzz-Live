import { onlyKnownNumbers } from "../ask/ask.js";
import { query } from "../db/pool.js";
import { getMatch, toDelivery, type BallRow } from "../feed/balls.js";
import { formatOvers, isInningsOver, summarize } from "../feed/cricket.js";
import { feedEvents } from "../feed/events.js";
import { askGemini, hasLlm } from "../llm/gemini.js";

const SYSTEM =
  "You summarise one finished cricket innings using ONLY the JSON facts. Never calculate new figures. Write numbers as digits. " +
  'Reply with only JSON: {"summary": "two sentences", "highlights": ["three short, different highlights"]}.';

export type Model = (prompt: string) => Promise<string>;
const gemini: Model = (prompt) => askGemini({ system: SYSTEM, prompt, json: true, timeoutMs: 15_000 });

/** Summarises the innings and stores it once. `force` skips the "is it over?" check (tests). */
export async function summariseInnings(
  matchId: string,
  game: number,
  innings: number,
  model: Model | null = hasLlm() ? gemini : null,
  force = false,
): Promise<void> {
  const where = [matchId, game, innings];
  const done = await query("SELECT 1 FROM innings_summaries WHERE match_id = $1 AND game = $2 AND innings = $3", where);
  if (done.length) return;
  const rows = await query<BallRow>(
    "SELECT * FROM balls WHERE match_id = $1 AND game = $2 AND innings <= $3 ORDER BY seq",
    [matchId, game, innings],
  );
  const balls = rows.filter((r) => r.innings === innings);
  if (!balls.length) return;
  const match = await getMatch(matchId);
  const s = summarize(balls.map(toDelivery));
  const first = rows.filter((r) => r.innings === 1).at(-1);
  const target = innings === 2 && first ? first.score_runs + 1 : null;
  if (!force && !isInningsOver(s, match.overs_per_innings, match.lineup_a?.length ?? 11, target)) return;

  const team = balls[0]!.batting_team;
  const [batter, batting] = [...s.batters].sort((a, b) => b[1].runs - a[1].runs)[0]!;
  const [bowler, bowling] = [...s.bowlers].sort((a, b) => b[1].wickets - a[1].wickets || a[1].runs - b[1].runs)[0]!;
  const facts = {
    team, runs: s.runs, wickets: s.wickets, overs: formatOvers(s.legalBalls), target,
    topBatter: { name: batter, runs: batting.runs, balls: batting.balls },
    bestBowler: { name: bowler, wickets: bowling.wickets, runsConceded: bowling.runs },
    fours: balls.filter((r) => r.runs_bat === 4).length,
    sixes: balls.filter((r) => r.runs_bat === 6).length,
  };
  let result = {
    summary: `${team} made ${facts.runs}/${facts.wickets} in ${facts.overs} overs.`,
    highlights: [
      `${batter} top scored with ${batting.runs} off ${batting.balls} balls.`,
      `${bowler} took ${bowling.wickets} for ${bowling.runs}.`,
      `The innings had ${facts.fours} fours and ${facts.sixes} sixes.`,
    ],
  };
  if (model) {
    try {
      const reply = JSON.parse(await model(JSON.stringify(facts)));
      const texts = [reply?.summary, ...(Array.isArray(reply?.highlights) ? reply.highlights : [])];
      if (texts.length === 4 && texts.every((t) => typeof t === "string" && t.trim() && onlyKnownNumbers(t, facts))) {
        result = { summary: reply.summary, highlights: reply.highlights };
      }
    } catch (err) {
      console.warn(`[summary] using a plain summary: ${(err as Error).message}`);
    }
  }
  await query(
    "INSERT INTO innings_summaries (match_id, game, innings, summary, highlights) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
    [...where, result.summary, JSON.stringify(result.highlights)],
  );
}

/** Watches for the ball that ends an innings. Returns a stop function. */
export function startSummaries(): () => void {
  const busy = new Set<string>();
  const onBall = (matchId: string, seq: number) => {
    void (async () => {
      const [ball] = await query<BallRow>("SELECT * FROM balls WHERE match_id = $1 AND seq = $2", [matchId, seq]);
      if (!ball) return;
      // Cheap check first: only an innings that might be over is worth loading.
      const match = await getMatch(matchId);
      const over = ball.score_legal_balls >= match.overs_per_innings * 6 || ball.score_wickets >= 10 || ball.innings === 2;
      const key = `${matchId}/${ball.game}/${ball.innings}`;
      if (!over || busy.has(key)) return;
      busy.add(key);
      try {
        await summariseInnings(matchId, ball.game, ball.innings);
      } finally {
        busy.delete(key);
      }
    })().catch((err) => console.error("[summary] failed", err));
  };
  feedEvents.on("ball", onBall);
  return () => void feedEvents.off("ball", onBall);
}
