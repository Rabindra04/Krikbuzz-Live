import { useEffect, useState } from "react";
import { getLeaderboard } from "../api";
import { useAuth } from "../auth";
import type { Standing } from "../types";

/** The top five, and the fan's own place if they are further down. */
export function Leaderboard({ matchId, refreshKey }: { matchId: string; refreshKey: string }) {
  const { token } = useAuth();
  const [data, setData] = useState<{ leaderboard: Standing[]; me: Standing | null } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    getLeaderboard(matchId, token, abort.signal)
      .then((answer) => {
        setData(answer);
        setFailed(false);
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      });
    return () => abort.abort();
  }, [matchId, token, refreshKey]);

  const top = data?.leaderboard.slice(0, 5) ?? [];
  const me = data?.me;
  const rows = me && !top.some((s) => s.userId === me.userId) ? [...top, me] : top;

  return (
    <section className="card board" aria-label="Leaderboard">
      <h2>Leaderboard</h2>
      {!data ? (
        <p className="muted">{failed ? "The leaderboard did not load. It will try again." : "Loading…"}</p>
      ) : rows.length === 0 ? (
        <p className="muted">No predictions yet. Be the first.</p>
      ) : (
        <ol>
          {rows.map((s) => (
            <li key={s.userId} className={s.userId === me?.userId ? "me" : undefined}>
              <span className="rank">{s.rank}</span>
              <span className="name">
                {s.name}
                {s.userId === me?.userId && " (you)"}
              </span>
              <strong>{s.points} pts</strong>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
