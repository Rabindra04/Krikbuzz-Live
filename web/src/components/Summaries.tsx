import { useEffect, useState } from "react";
import { api } from "../api";

interface Summary {
  game: number;
  innings: number;
  summary: string;
  highlights: string[];
}

export function Summaries({ matchId }: { matchId: string }) {
  const [list, setList] = useState<Summary[]>([]);

  useEffect(() => {
    let stopped = false;
    const load = () =>
      api<{ summaries?: Summary[] }>(`/api/matches/${encodeURIComponent(matchId)}/summaries`)
        .then((r) => !stopped && setList(r.summaries ?? []))
        .catch(() => {}); // the last list stays; the next try may work
    void load();
    const timer = setInterval(load, 10_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [matchId]);

  if (!list.length) return null;
  return (
    <section className="card chat" aria-label="Innings summaries">
      <h2>Innings summaries</h2>
      {list.map((s) => (
        <article key={`${s.game}-${s.innings}`}>
          <h3>
            Game {s.game}, innings {s.innings}
          </h3>
          <p>{s.summary}</p>
          <ul>
            {s.highlights.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </article>
      ))}
    </section>
  );
}
