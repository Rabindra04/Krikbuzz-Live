import type { Ball } from "../types";
import { useEffect, useState } from "react";
import type { ConnectionStatus } from "../live/socket";
import { useLiveMatch } from "../live/useLiveMatch";
import { Ask } from "./Ask";
import { Summaries } from "./Summaries";
import { BallFeed } from "./BallFeed";
import { Chat } from "./Chat";
import { Leaderboard } from "./Leaderboard";
import { PredictionCard } from "./PredictionCard";
import { Scoreboard } from "./Scoreboard";
import { WicketAlerts } from "./WicketAlerts";

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

function ConnectionBar({ status, online, savedAt }: { status: ConnectionStatus; online: boolean; savedAt: number | null }) {
  const time = savedAt && new Date(savedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const [tone, text] = savedAt
    ? (["down", `Offline. Showing the scorecard saved at ${time}.`] as const)
    : !online
    ? (["down", "You are offline. Missed balls will load when your network is back."] as const)
    : status === "live"
      ? (["live", "Live"] as const)
      : status === "connecting"
        ? (["wait", "Connecting to the live feed…"] as const)
        : status === "reconnecting"
          ? (["down", "Connection lost. Reconnecting…"] as const)
          : (["down", "Live updates are not available for this match."] as const);
  return (
    <p className={`connection ${tone}`} role="status">
      <span className="dot" aria-hidden="true" />
      {text}
    </p>
  );
}

function announcement(ball: Ball | undefined): string {
  if (!ball) return "";
  const what = ball.isWicket ? "Wicket!" : ball.runsBat === 6 ? "Six!" : ball.runsBat === 4 ? "Four!" : "";
  if (!what) return "";
  return `${what} ${ball.battingTeam} ${ball.score.runs} for ${ball.score.wickets} after ${ball.score.overs} overs.`;
}

export function MatchCentre({ matchId, onLogin }: { matchId: string; onLogin: () => void }) {
  const match = useLiveMatch(matchId);
  const online = useOnline();
  // Goes up when the fan makes a pick, so the leaderboard shows them straight away.
  const [picks, setPicks] = useState(0);

  if (match.phase === "loading") {
    return (
      <div className="stack" role="status" aria-busy="true">
        <span className="sr-only">Loading the match…</span>
        <div className="skeleton tall" />
        <div className="skeleton" />
        <div className="skeleton tall" />
      </div>
    );
  }

  if (match.phase === "error" || !match.scoreboard) {
    return (
      <section className="card problem" role="alert">
        <span className="problem-mark" aria-hidden="true">
          !
        </span>
        <h1>We could not load the match</h1>
        <p>{match.error ?? "Something went wrong. Try again."}</p>
        <button type="button" className="primary" onClick={match.retry}>
          Try again
        </button>
      </section>
    );
  }

  const balls = match.feed.balls;
  const newest = balls[balls.length - 1];
  // Changes when an over starts or ends or the innings turns: time to ask the server again.
  const overKey = newest
    ? [newest.game, newest.innings, newest.over, newest.score.legalBalls % 6 === 0, newest.score.wickets].join(".")
    : "none";
  return (
    <div className="stack match">
      <h1 className="sr-only">{match.scoreboard.title}</h1>
      {/* Screen readers hear the big moments, not every ball. */}
      <p className="sr-only" aria-live="polite" data-testid="announce">
        {announcement(newest)}
      </p>
      <ConnectionBar status={match.connection} online={online} savedAt={match.savedAt} />
      <div className="column">
        <Scoreboard scoreboard={match.scoreboard} newest={newest} />
        <PredictionCard matchId={matchId} overKey={overKey} onLogin={onLogin} onPick={() => setPicks((n) => n + 1)} />
        <Leaderboard matchId={matchId} refreshKey={`${overKey}.${picks}`} />
        <WicketAlerts matchId={matchId} onLogin={onLogin} />
        <Ask matchId={matchId} onLogin={onLogin} />
        <Chat matchId={matchId} live={match.connection === "live"} onChat={match.onChat} onLogin={onLogin} />
      </div>
      <Summaries matchId={matchId} />
      <BallFeed balls={balls} />
    </div>
  );
}
