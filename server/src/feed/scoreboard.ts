import { pool, query } from "../db/pool.js";
import {
  firstInningsTarget,
  getMatch,
  sidesFor,
  toDelivery,
  type BallRow,
  type MatchRow,
} from "./balls.js";
import {
  formatOvers,
  isInningsOver,
  nextPositions,
  runRate,
  summarize,
  type Delivery,
} from "./cricket.js";

/** How one ball is shown in the "this over" strip: "0", "4", "W", "wd", "nb", "2lb"... */
export function ballLabel(d: Delivery): string {
  if (d.isWicket) return "W";
  switch (d.extraType) {
    case "wide":
      return d.extras > 1 ? `${d.extras}wd` : "wd";
    case "no_ball":
      return d.runsBat > 0 ? `nb+${d.runsBat}` : "nb";
    case "bye":
      return `${d.extras}b`;
    case "leg_bye":
      return `${d.extras}lb`;
    default:
      return String(d.runsBat);
  }
}

interface InningsLine {
  innings: number;
  batting_team: string;
  score_runs: number;
  score_wickets: number;
  score_legal_balls: number;
}

/** The last ball of each innings of a game holds that innings' final score. */
async function inningsLines(matchId: string, game: number): Promise<InningsLine[]> {
  return query<InningsLine>(
    `SELECT DISTINCT ON (innings) innings, batting_team, score_runs, score_wickets, score_legal_balls
     FROM balls WHERE match_id = $1 AND game = $2
     ORDER BY innings, seq DESC`,
    [matchId, game],
  );
}

function resultText(match: MatchRow, game: number, lines: InningsLine[]): string | null {
  const first = lines.find((l) => l.innings === 1);
  const second = lines.find((l) => l.innings === 2);
  if (!first || !second) return null;
  if (second.score_runs > first.score_runs) {
    const size = sidesFor(match, game, 2).batting.lineup.length;
    const left = size - 1 - second.score_wickets;
    return `${second.batting_team} won by ${left} wicket${left === 1 ? "" : "s"}`;
  }
  if (second.score_runs < first.score_runs) {
    const by = first.score_runs - second.score_runs;
    return `${first.batting_team} won by ${by} run${by === 1 ? "" : "s"}`;
  }
  return "Match tied";
}

/** The live scoreboard of a match, worked out from the stored balls. */
export async function getScoreboard(matchId: string) {
  const match = await getMatch(matchId);
  const last = (
    await query<BallRow>("SELECT * FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1", [matchId])
  )[0];

  const game = last?.game ?? 1;
  const innings = last?.innings ?? 1;
  const { batting, bowling } = sidesFor(match, game, innings);

  const rows = last
    ? await query<BallRow>(
        `SELECT * FROM balls WHERE match_id = $1 AND game = $2 AND innings = $3 AND seq <= $4
         ORDER BY seq ASC`,
        [matchId, game, innings, last.seq],
      )
    : [];
  const deliveries = rows.map(toDelivery);
  const sum = summarize(deliveries);

  const target = innings === 2 ? await firstInningsTarget(pool, matchId, game) : null;
  const totalBalls = match.overs_per_innings * 6;
  const ballsRemaining = Math.max(0, totalBalls - sum.legalBalls);
  const inningsComplete =
    rows.length > 0 && isInningsOver(sum, match.overs_per_innings, batting.lineup.length, target);

  const lines = last ? await inningsLines(matchId, game) : [];
  const first = innings === 2 ? lines.find((l) => l.innings === 1) : undefined;
  const result = inningsComplete && innings === 2 ? resultText(match, game, lines) : null;
  const previousResult =
    game > 1 ? resultText(match, game - 1, await inningsLines(matchId, game - 1)) : null;

  // Who is at the crease now. While the innings is still going this is who faces the next ball.
  const lineupOk = batting.lineup.length >= 2 && bowling.lineup.length >= 1;
  const lastDelivery = deliveries[deliveries.length - 1];
  const at =
    lineupOk && !inningsComplete
      ? nextPositions(lastDelivery, sum, batting.lineup, bowling.lineup)
      : lastDelivery;
  const batter = (name: string | undefined) => {
    if (!name) return null;
    const b = sum.batters.get(name);
    return { name, runs: b?.runs ?? 0, balls: b?.balls ?? 0, fours: b?.fours ?? 0, sixes: b?.sixes ?? 0 };
  };
  const bowler = (name: string | undefined) => {
    if (!name) return null;
    const b = sum.bowlers.get(name);
    return {
      name,
      overs: formatOvers(b?.legalBalls ?? 0),
      runs: b?.runs ?? 0,
      wickets: b?.wickets ?? 0,
    };
  };

  // The balls of the over in progress (or the over just finished).
  const overNo = lastDelivery?.over;
  const thisOver = deliveries.filter((d) => d.over === overNo).map(ballLabel);

  const requiredRuns = target !== null ? Math.max(0, target - sum.runs) : null;
  return {
    matchId,
    title: match.title,
    status: match.status,
    game,
    innings,
    battingTeam: batting.team,
    bowlingTeam: bowling.team,
    runs: sum.runs,
    wickets: sum.wickets,
    overs: formatOvers(sum.legalBalls),
    legalBalls: sum.legalBalls,
    oversPerInnings: match.overs_per_innings,
    runRate: runRate(sum.runs, sum.legalBalls),
    target,
    requiredRuns,
    ballsRemaining,
    requiredRunRate:
      requiredRuns !== null && ballsRemaining > 0 ? runRate(requiredRuns, ballsRemaining) : null,
    inningsComplete,
    result,
    previousResult,
    firstInnings: first
      ? {
          battingTeam: first.batting_team,
          runs: first.score_runs,
          wickets: first.score_wickets,
          overs: formatOvers(first.score_legal_balls),
        }
      : null,
    striker: batter(at?.striker),
    nonStriker: batter(at?.nonStriker),
    bowler: bowler(at?.bowler),
    thisOver,
    lastSeq: last?.seq ?? 0,
    updatedAt: (last?.created_at ?? match.created_at).toISOString(),
  };
}
