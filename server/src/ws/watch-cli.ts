// Watch a match in the terminal:  npm run watch-live            (live balls only)
//                                 npm run watch-live -- 120     (catch up after seq 120, then live)
import { WebSocket } from "ws";
import { config } from "../config.js";
import type { Ball } from "../feed/balls.js";

const since = process.argv[2];
const url = `ws://localhost:${config.port}/ws?matchId=demo${since ? `&since=${since}` : ""}`;
const socket = new WebSocket(url);

socket.on("open", () => console.log(`connected to ${url}  (Ctrl+C to stop)`));
socket.on("message", (data) => {
  const b = JSON.parse(String(data)) as Ball;
  if (b.type !== "ball") return; // chat messages
  const what = b.isWicket ? "WICKET" : `${b.runs} run(s)${b.extraType ? ` ${b.extraType}` : ""}`;
  console.log(
    `seq ${b.seq} | ${b.over}.${b.ball} ${b.bowler} to ${b.striker}: ${what} | ` +
      `${b.battingTeam} ${b.score.runs}/${b.score.wickets} (${b.score.overs})`,
  );
});
socket.on("error", (err) => console.error(`could not connect: ${err.message || "is npm run dev running?"}`));
socket.on("close", (code, reason) => console.log(`closed (${code}) ${reason}`));
