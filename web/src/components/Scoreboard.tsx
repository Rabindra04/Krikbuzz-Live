import type { CSSProperties } from "react";
import { ballLabel, ballTone, overLabels, oversProgress } from "../format";
import { liveScore } from "../live/feed";
import { teamHue, teamInitials } from "../team";
import type { Ball, BatterLine, Scoreboard as ScoreboardData } from "../types";

function Badge({ team }: { team: string }) {
  return (
    <span className="badge" style={{ "--h": teamHue(team) } as CSSProperties} aria-hidden="true">
      {teamInitials(team)}
    </span>
  );
}

function Batter({ line, onStrike }: { line: BatterLine; onStrike: boolean }) {
  return (
    <tr className={onStrike ? "on-strike" : undefined}>
      <th scope="row">
        {line.name}
        {onStrike && (
          <span className="strike" title="On strike">
            {" "}
            *<span className="sr-only"> (on strike)</span>
          </span>
        )}
      </th>
      <td>{line.runs}</td>
      <td>{line.balls}</td>
      <td>{line.fours}</td>
      <td>{line.sixes}</td>
      <td>{line.balls > 0 ? ((line.runs / line.balls) * 100).toFixed(0) : "–"}</td>
    </tr>
  );
}

const MOMENTS: Record<string, string> = { four: "Four!", six: "Six!", wicket: "Wicket!" };

export function Scoreboard({ scoreboard: sb, newest }: { scoreboard: ScoreboardData; newest: Ball | undefined }) {
  const score = liveScore(sb, newest);
  const started = sb.lastSeq > 0 || newest !== undefined;
  const ahead = newest !== undefined && newest.seq > sb.lastSeq;
  const bowlingTeam = ahead ? newest.bowlingTeam : sb.bowlingTeam;
  const legalBalls = ahead ? newest.score.legalBalls : sb.legalBalls;
  const progress = Math.max(0, Math.min(100, (legalBalls / (sb.oversPerInnings * 6)) * 100));
  const tone = newest ? ballTone(ballLabel(newest)) : null;
  const moment = tone ? MOMENTS[tone] : undefined;
  const labels = overLabels(sb);

  return (
    <section className="scoreboard" aria-label="Scoreboard">
      <div className="hero" style={{ "--h": teamHue(score.battingTeam) } as CSSProperties}>
        {moment && newest && (
          <p key={newest.seq} className={`moment ${tone}`} aria-hidden="true">
            {moment}
          </p>
        )}
        <p className="eyebrow">
          Game {score.game} · Innings {score.innings} · {sb.oversPerInnings} overs
        </p>

        <div className="matchup">
          <div className="side">
            <Badge team={score.battingTeam} />
            <div>
              <p className="team">{score.battingTeam}</p>
              <p className="tag on">Batting</p>
            </div>
          </div>
          <div className="side away">
            <Badge team={bowlingTeam} />
            <div>
              <p className="team">{bowlingTeam}</p>
              <p className="tag">Bowling</p>
            </div>
          </div>
        </div>

        <div className="headline">
          <p className="score" key={`${score.runs}-${score.wickets}`}>
            {score.runs}
            <span className="slash">/</span>
            {score.wickets}
          </p>
          <dl className="rates">
            <div>
              <dt>Overs</dt>
              <dd>
                {score.overs}
                <span className="of"> / {sb.oversPerInnings}</span>
              </dd>
            </div>
            <div>
              <dt>Run rate</dt>
              <dd>{score.runRate.toFixed(2)}</dd>
            </div>
          </dl>
        </div>

        <div className="progress" aria-hidden="true">
          <span style={{ width: `${progress}%` }} />
        </div>
        <p className="progress-label">{oversProgress(score.overs, sb.oversPerInnings)}</p>

        {!started && <p className="note">The match has not started yet. The first ball will show up here.</p>}

        {sb.result ? (
          <p className="note result">{sb.result}</p>
        ) : sb.target !== null && sb.requiredRuns !== null ? (
          <p className="note chase">
            Target {sb.target}. Need <strong>{sb.requiredRuns}</strong> from <strong>{sb.ballsRemaining}</strong>{" "}
            {sb.ballsRemaining === 1 ? "ball" : "balls"}
            {sb.requiredRunRate !== null && <> · Required rate {sb.requiredRunRate.toFixed(2)}</>}
          </p>
        ) : sb.inningsComplete ? (
          <p className="note">Innings over. {sb.bowlingTeam} bat next.</p>
        ) : null}

        {sb.firstInnings && (
          <p className="first-innings">
            {sb.firstInnings.battingTeam} {sb.firstInnings.runs}/{sb.firstInnings.wickets} ({sb.firstInnings.overs} ov)
          </p>
        )}
      </div>

      {(sb.striker || sb.nonStriker || sb.bowler || sb.thisOver.length > 0) && (
        <div className="card crease">
          {(sb.striker || sb.nonStriker) && (
            <table className="players">
              <caption className="sr-only">Batters at the crease</caption>
              <thead>
                <tr>
                  <th scope="col">Batter</th>
                  <th scope="col">
                    <abbr title="Runs">R</abbr>
                  </th>
                  <th scope="col">
                    <abbr title="Balls faced">B</abbr>
                  </th>
                  <th scope="col">
                    <abbr title="Fours">4s</abbr>
                  </th>
                  <th scope="col">
                    <abbr title="Sixes">6s</abbr>
                  </th>
                  <th scope="col">
                    <abbr title="Strike rate">SR</abbr>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sb.striker && <Batter line={sb.striker} onStrike />}
                {sb.nonStriker && <Batter line={sb.nonStriker} onStrike={false} />}
              </tbody>
            </table>
          )}

          {sb.bowler && (
            <p className="bowler">
              <span className="label">{labels.bowler}</span>
              <span className="who-bowls">{sb.bowler.name}</span>
              {sb.bowler.overs === "0.0" ? (
                <span className="figures yet">Yet to bowl</span>
              ) : (
                <span className="figures">
                  {sb.bowler.wickets}/{sb.bowler.runs} ({sb.bowler.overs})
                </span>
              )}
            </p>
          )}

          {sb.thisOver.length > 0 && (
            <div className="this-over">
              <span className="label">{labels.strip}</span>
              <ol aria-label={`Balls of ${labels.strip.toLowerCase()}`}>
                {sb.thisOver.map((label, i) => (
                  <li key={i} className={`chip ${ballTone(label)}`}>
                    {label}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      {sb.previousResult && <p className="last-game">Last game: {sb.previousResult}</p>}
    </section>
  );
}
