import type { Ball, Bucket, ChatMessage, OverRef, Prediction, Scoreboard, Standing, User } from "./types";

/** Empty = same address as the web app (Vite passes /api on to the API). */
const BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

/** An answer from the API that is not a success. `status` 0 = the server could not be reached. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
  }
}

interface Options {
  method?: string;
  body?: unknown;
  token?: string | null;
  signal?: AbortSignal;
}

export async function api<T>(path: string, { method = "GET", body, token, signal }: Options = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      signal,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(0, "Cannot reach the server. Check your connection and try again.");
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // No JSON in the answer (for example the API is not running behind the proxy).
  }
  if (!res.ok) {
    const e = (data ?? {}) as { error?: unknown; code?: unknown };
    throw new ApiError(
      res.status,
      typeof e.error === "string" ? e.error : "Something went wrong. Try again.",
      typeof e.code === "string" ? e.code : undefined,
    );
  }
  return data as T;
}

/** The WebSocket address for a match. Leave `since` out for live balls only. */
export function liveUrl(matchId: string, since: number): string {
  const origin = BASE || window.location.origin;
  const url = new URL("/ws", origin.replace(/^http/, "ws"));
  url.searchParams.set("matchId", matchId);
  url.searchParams.set("since", String(since));
  return url.toString();
}

const m = (id: string) => `/api/matches/${encodeURIComponent(id)}`;

export const getScoreboard = (id: string, signal?: AbortSignal) =>
  api<{ scoreboard: Scoreboard }>(`${m(id)}/scoreboard`, { signal }).then((r) => r.scoreboard);

export const getBalls = (id: string, since: number, signal?: AbortSignal) =>
  api<{ balls: Ball[] }>(`${m(id)}/balls?since=${since}`, { signal }).then((r) => r.balls);

export interface Session {
  token: string;
  user: User;
}

export const signup = (input: { email: string; password: string; name: string }) =>
  api<Session>("/api/auth/signup", { method: "POST", body: input });

export const login = (input: { email: string; password: string }) =>
  api<Session>("/api/auth/login", { method: "POST", body: input });

export const me = (token: string, signal?: AbortSignal) =>
  api<{ user: User }>("/api/auth/me", { token, signal }).then((r) => r.user);

export const getPredictions = (id: string, token: string, signal?: AbortSignal) =>
  api<{ next: OverRef; predictions: Prediction[] }>(`${m(id)}/predictions`, { token, signal });

export const predict = (id: string, token: string, input: { innings: number; over: number; bucket: Bucket }) =>
  api<{ prediction: Prediction }>(`${m(id)}/predictions`, { method: "POST", token, body: input });

export const getLeaderboard = (id: string, token: string | null, signal?: AbortSignal) =>
  api<{ leaderboard: Standing[]; me: Standing | null }>(`${m(id)}/leaderboard`, { token, signal });

export const getChat = (id: string, signal?: AbortSignal) =>
  api<{ messages: ChatMessage[] }>(`${m(id)}/chat`, { signal }).then((r) => r.messages);

export const sendChat = (id: string, token: string, text: string) =>
  api<{ message: ChatMessage }>(`${m(id)}/chat`, { method: "POST", token, body: { text } }).then((r) => r.message);
