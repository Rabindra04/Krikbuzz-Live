import { useCallback, useEffect, useReducer, useState } from "react";
import { ApiError, getBalls, getScoreboard, liveUrl } from "../api";
import type { Ball, ChatMessage, Scoreboard } from "../types";
import { addBalls, addCommentary, emptyFeed, type Feed } from "./feed";
import { readMatch, saveMatch, type SavedMatch } from "./offline";
import { LiveSocket, type ConnectionStatus } from "./socket";

/** How many earlier balls to show when the screen opens. */
const INITIAL_BALLS = 36;

export interface LiveMatch {
  phase: "loading" | "ready" | "error";
  error: string | null;
  scoreboard: Scoreboard | null;
  feed: Feed;
  connection: ConnectionStatus;
  /** Set while showing the copy saved on this phone: when it was saved. */
  savedAt: number | null;
}

type Action =
  | { type: "loading" }
  | { type: "loaded"; scoreboard: Scoreboard; balls: Ball[] }
  | { type: "failed"; error: string }
  | { type: "offline"; saved: SavedMatch }
  | { type: "ball"; ball: Ball }
  | { type: "commentary"; lines: Map<number, string> }
  | { type: "scoreboard"; scoreboard: Scoreboard }
  | { type: "connection"; status: ConnectionStatus };

const initial: LiveMatch = {
  phase: "loading",
  error: null,
  scoreboard: null,
  feed: emptyFeed,
  connection: "connecting",
  savedAt: null,
};

export function reduce(state: LiveMatch, action: Action): LiveMatch {
  switch (action.type) {
    case "loading":
      return initial;
    case "loaded": {
      const feed = addBalls(emptyFeed, action.balls);
      return {
        ...state,
        phase: "ready",
        error: null,
        savedAt: null,
        scoreboard: action.scoreboard,
        feed: { balls: feed.balls, lastSeq: Math.max(feed.lastSeq, action.scoreboard.lastSeq) },
      };
    }
    case "failed":
      return { ...initial, phase: "error", error: action.error };
    case "offline":
      return {
        ...initial,
        phase: "ready",
        scoreboard: action.saved.scoreboard,
        feed: addBalls(emptyFeed, action.saved.balls),
        savedAt: action.saved.savedAt,
      };
    case "ball": {
      const feed = addBalls(state.feed, [action.ball]);
      return feed === state.feed ? state : { ...state, feed };
    }
    case "commentary": {
      const feed = addCommentary(state.feed, action.lines);
      return feed === state.feed ? state : { ...state, feed };
    }
    case "scoreboard":
      // An answer that is older than what is already shown is thrown away.
      if (state.scoreboard && action.scoreboard.lastSeq < state.scoreboard.lastSeq) return state;
      return { ...state, scoreboard: action.scoreboard };
    case "connection":
      return state.connection === action.status ? state : { ...state, connection: action.status };
  }
}

/** Loads a match, then keeps it live: every ball over the WebSocket, with catch-up after a drop. */
export type ChatListener = (message: ChatMessage) => void;

export function useLiveMatch(
  matchId: string,
): LiveMatch & { retry: () => void; onChat: (listener: ChatListener) => () => void } {
  const [state, dispatch] = useReducer(reduce, initial);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  // Chat messages arrive on the same socket; the chat box listens here.
  const [chatListeners] = useState(() => new Set<ChatListener>());
  const onChat = useCallback(
    (listener: ChatListener) => {
      chatListeners.add(listener);
      return () => void chatListeners.delete(listener);
    },
    [chatListeners],
  );

  useEffect(() => {
    const abort = new AbortController();
    let stopped = false;
    let lastSeq = 0;
    let socket: LiveSocket | null = null;

    // The full scoreboard (batters, bowler, target) is fetched again after each ball.
    // Only one request runs at a time; balls that arrive meanwhile ask for one more.
    let busy = false;
    let again = false;
    async function refreshScoreboard() {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        do {
          again = false;
          const scoreboard = await getScoreboard(matchId, abort.signal);
          if (stopped) return;
          dispatch({ type: "scoreboard", scoreboard });
        } while (again);
      } catch {
        // The headline score still comes from the ball itself; the next ball tries again.
      } finally {
        busy = false;
      }
    }

    // Lines written while the phone was offline are not pushed again: fetch them.
    async function refreshCommentary() {
      try {
        const balls = await getBalls(matchId, Math.max(0, lastSeq - INITIAL_BALLS), abort.signal);
        const lines = new Map<number, string>();
        for (const b of balls) if (b.commentary) lines.set(b.seq, b.commentary);
        if (!stopped) dispatch({ type: "commentary", lines });
      } catch {
        // The feed works without them.
      }
    }

    // With a saved copy, a missing server is not an error: show the copy and keep trying.
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retryNow: (() => void) | null = null;
    const pause = () =>
      new Promise<void>((resolve) => {
        retryNow = resolve;
        retryTimer = setTimeout(resolve, 5000);
      }).finally(() => {
        clearTimeout(retryTimer);
        retryNow = null;
      });

    async function load() {
      dispatch({ type: "loading" });
      let showingSaved = false;
      for (;;) {
        try {
          const scoreboard = await getScoreboard(matchId, abort.signal);
          const balls = await getBalls(matchId, Math.max(0, scoreboard.lastSeq - INITIAL_BALLS), abort.signal);
          if (stopped) return;
          lastSeq = Math.max(scoreboard.lastSeq, balls[balls.length - 1]?.seq ?? 0);
          dispatch({ type: "loaded", scoreboard, balls });
          break;
        } catch (err) {
          if (stopped) return;
          const unreachable = err instanceof ApiError && (err.status === 0 || err.status >= 500);
          const saved = unreachable ? readMatch(matchId) : null;
          if (saved) {
            if (!showingSaved) dispatch({ type: "offline", saved });
            showingSaved = true;
            await pause();
            if (stopped) return;
            continue;
          }
          const error =
            err instanceof ApiError
              ? err.status === 404
                ? "This match does not exist."
                : err.message
              : "Something went wrong. Try again.";
          dispatch({ type: "failed", error });
          return;
        }
      }
      socket = new LiveSocket({
        url: (since) => liveUrl(matchId, since),
        getSince: () => lastSeq,
        onBall: (ball) => {
          if (ball.seq <= lastSeq) return;
          lastSeq = ball.seq;
          dispatch({ type: "ball", ball });
          void refreshScoreboard();
        },
        onStatus: (status) => {
          dispatch({ type: "connection", status });
          if (status === "live") void refreshCommentary();
        },
        onCommentary: (seq, text) => dispatch({ type: "commentary", lines: new Map([[seq, text]]) }),
        onChat: (message) => chatListeners.forEach((listener) => listener(message)),
      });
      socket.start();
    }
    void load();

    // The network came back, or the fan returned to the tab: do not wait for the timer.
    const wake = () => {
      if (document.visibilityState === "hidden") return;
      retryNow?.();
      socket?.reconnectNow();
    };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);

    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      abort.abort();
      socket?.stop();
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [matchId, attempt, chatListeners]);

  // Keep the offline copy fresh.
  useEffect(() => {
    if (state.phase === "ready" && state.scoreboard && state.savedAt === null) {
      saveMatch(matchId, state.scoreboard, state.feed.balls);
    }
  }, [matchId, state.phase, state.scoreboard, state.feed, state.savedAt]);

  return { ...state, retry, onChat };
}
