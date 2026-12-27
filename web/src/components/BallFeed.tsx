import { ballLabel, ballTone, describeBall, overBall } from "../format";
import type { Ball } from "../types";

/** The ball-by-ball feed, newest first. `balls` comes in oldest first. */
export function BallFeed({ balls }: { balls: Ball[] }) {
  if (!balls.length) {
    return (
      <section className="card feed" aria-label="Ball by ball">
        <h2>Ball by ball</h2>
        <p className="empty">No balls yet. The first ball will appear here the moment it is bowled.</p>
      </section>
    );
  }

  const newestFirst = balls.slice().reverse();
  return (
    <section className="card feed" aria-label="Ball by ball">
      <h2>Ball by ball</h2>
      <ol>
        {newestFirst.map((ball, i) => {
          const above = newestFirst[i - 1];
          const newGroup = !above || above.game !== ball.game || above.innings !== ball.innings;
          const label = ballLabel(ball);
          return (
            <li key={ball.seq}>
              {newGroup && (
                <p className="group">
                  Game {ball.game} · Innings {ball.innings} · {ball.battingTeam} batting
                </p>
              )}
              <div className={`row ${ballTone(label)}`}>
                <span className={`chip ${ballTone(label)}`} aria-hidden="true">
                  {label}
                </span>
                <span className="over">{overBall(ball)}</span>
                <span className="what">
                  {describeBall(ball)}
                  {ball.commentary && <span className="commentary">{ball.commentary}</span>}
                </span>
                <span className="after">
                  <span className="sr-only">Score </span>
                  {ball.score.runs}/{ball.score.wickets}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
