/** One delivery, exactly as the API and the WebSocket send it. */
export interface Ball {
  type: "ball";
  matchId: string;
  seq: number;
  game: number;
  innings: number;
  /** 0-based: the first over is over 0. */
  over: number;
  ball: number;
  isLegal: boolean;
  battingTeam: string;
  bowlingTeam: string;
  striker: string;
  nonStriker: string;
  bowler: string;
  runsBat: number;
  extras: number;
  extraType: string | null;
  runs: number;
  isWicket: boolean;
  wicketKind: string | null;
  dismissed: string | null;
  commentary: string | null;
  score: { runs: number; wickets: number; overs: string; legalBalls: number; runRate: number };
  createdAt: string;
}

export interface BatterLine {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
}

export interface BowlerLine {
  name: string;
  overs: string;
  runs: number;
  wickets: number;
}

export interface Scoreboard {
  matchId: string;
  title: string;
  status: string;
  game: number;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  legalBalls: number;
  oversPerInnings: number;
  runRate: number;
  target: number | null;
  requiredRuns: number | null;
  ballsRemaining: number;
  requiredRunRate: number | null;
  inningsComplete: boolean;
  result: string | null;
  previousResult: string | null;
  firstInnings: { battingTeam: string; runs: number; wickets: number; overs: string } | null;
  striker: BatterLine | null;
  nonStriker: BatterLine | null;
  bowler: BowlerLine | null;
  thisOver: string[];
  lastSeq: number;
  updatedAt: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: "fan" | "admin";
  createdAt: string;
}

export const BUCKETS = ["0-5", "6-10", "11+"] as const;
export type Bucket = (typeof BUCKETS)[number];

export interface OverRef {
  game: number;
  innings: number;
  /** 0-based, like the "over" of a ball. */
  over: number;
}

export interface Prediction extends OverRef {
  id: string;
  matchId: string;
  bucket: Bucket;
  status: "open" | "scored" | "void";
  runs: number | null;
  points: number | null;
}

export interface Standing {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exact: number;
  played: number;
}

export interface ChatMessage {
  type: "chat";
  id: number;
  matchId: string;
  userId: string;
  name: string;
  text: string;
  createdAt: string;
}
