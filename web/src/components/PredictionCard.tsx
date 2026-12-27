import { useCallback, useEffect, useState } from "react";
import { ApiError, getPredictions, predict } from "../api";
import { useAuth } from "../auth";
import { BUCKETS, type Bucket, type OverRef, type Prediction } from "../types";

interface Props {
  matchId: string;
  /** Changes whenever an over starts or ends. */
  overKey: string;
  onLogin: () => void;
  onPick: () => void;
}

const sameOver = (a: OverRef, b: OverRef) => a.game === b.game && a.innings === b.innings && a.over === b.over;

function outcome(p: Prediction): string {
  if (p.status === "open") return "Waiting";
  if (p.status === "void") return "Not bowled";
  return `${p.runs} ${p.runs === 1 ? "run" : "runs"} · +${p.points}`;
}

/** "How many runs in the next over?" */
export function PredictionCard({ matchId, overKey, onLogin, onPick }: Props) {
  const { user, token } = useAuth();
  const [data, setData] = useState<{ next: OverRef; predictions: Prediction[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState<Bucket | null>(null);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const refresh = useCallback(() => setReload((n) => n + 1), []);
  const loggedIn = !!user && !!token;

  useEffect(() => {
    if (!loggedIn) {
      setData(null);
      return;
    }
    const abort = new AbortController();
    getPredictions(matchId, token, abort.signal)
      .then((answer) => {
        setData(answer);
        setFailed(false);
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      });
    return () => abort.abort();
  }, [matchId, loggedIn, token, overKey, reload]);

  const next = data?.next;
  const nextId = next ? `${next.game}.${next.innings}.${next.over}` : "";
  // A message about one over means nothing once the next one is open.
  useEffect(() => setMessage(""), [nextId]);

  if (!loggedIn) {
    return (
      <section className="card predict" aria-label="Predict the next over">
        <h2>Predict the next over</h2>
        <p className="hint">Guess the runs and climb the leaderboard. 10 points for the right range, 3 for the next one.</p>
        <button type="button" className="primary" onClick={onLogin}>
          Log in to predict
        </button>
      </section>
    );
  }

  const picked = next && data.predictions.find((p) => sameOver(p, next));

  async function choose(bucket: Bucket) {
    if (!next || !token) return;
    setSending(bucket);
    setMessage("");
    try {
      const { prediction } = await predict(matchId, token, { innings: next.innings, over: next.over, bucket });
      setData((d) => d && { ...d, predictions: [prediction, ...d.predictions].slice(0, 5) });
      onPick();
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
      refresh();
    } finally {
      setSending(null);
    }
  }

  return (
    <section className="card predict" aria-label="Predict the next over">
      <h2>{next ? `Predict over ${next.over + 1}` : "Predict the next over"}</h2>
      {next ? (
        <>
          <p className="hint">
            {picked
              ? `Locked in: ${picked.bucket} runs.`
              : `Runs in innings ${next.innings}, over ${next.over + 1}. One tap locks your pick.`}
          </p>
          <div className="buckets" role="group" aria-label={`Runs in over ${next.over + 1}`}>
            {BUCKETS.map((bucket) => (
              <button
                key={bucket}
                type="button"
                aria-pressed={picked?.bucket === bucket}
                disabled={!!picked || sending !== null}
                onClick={() => void choose(bucket)}
              >
                {bucket}
              </button>
            ))}
          </div>
        </>
      ) : failed ? (
        <>
          <p className="hint">Predictions did not load.</p>
          <button type="button" className="ghost" onClick={refresh}>
            Try again
          </button>
        </>
      ) : (
        <p className="hint">Loading…</p>
      )}
      <p className="said" aria-live="polite">
        {message}
      </p>
      {data && data.predictions.length > 0 && (
        <ul className="history" aria-label="Your recent predictions">
          {data.predictions.map((p) => (
            <li key={p.id}>
              <span>
                Over {p.over + 1}, innings {p.innings}: {p.bucket}
              </span>
              <strong>{outcome(p)}</strong>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
