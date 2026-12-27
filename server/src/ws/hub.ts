import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { remoteEvents } from "../bus/bridge.js";
import { chatEvents } from "../chat/events.js";
import type { ChatMessage } from "../chat/messages.js";
import { query } from "../db/pool.js";
import { ballsSince, type Ball } from "../feed/balls.js";
import { feedEvents } from "../feed/events.js";

/** A fan whose phone cannot keep up is dropped (it reconnects and catches up). */
const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;

interface Fan {
  socket: WebSocket;
  /** The seq of the last ball sent to this fan. A ball is only sent if it is newer. */
  lastSent: number;
  /** While missed balls are being loaded, new live balls wait here. null = live. */
  waiting: Ball[] | null;
}

/** Everyone watching one match. */
interface Room {
  fans: Set<Fan>;
  /** The seq of the last ball handed to this room. */
  cursor: number;
  /** Resolves once `cursor` has been read from the database. */
  ready: Promise<void>;
  pumping: boolean;
  /** A ball arrived while we were busy, so look again. */
  again: boolean;
}

export interface Hub {
  close(): void;
}

function send(fan: Fan, ball: Ball, json: string): void {
  if (ball.seq <= fan.lastSent || fan.socket.readyState !== WebSocket.OPEN) return;
  if (fan.socket.bufferedAmount > MAX_BUFFERED_BYTES) {
    fan.socket.terminate();
    return;
  }
  fan.socket.send(json);
  fan.lastSent = ball.seq;
}

/**
 * The WebSocket hub: /ws?matchId=<id>&since=<seq>
 *
 * - `since` given: first every stored ball after it, in order, then live balls.
 * - `since` left out: live balls only.
 * No ball is sent twice and none is skipped.
 */
export function attachHub(server: Server, { heartbeatMs = 30_000 } = {}): Hub {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const rooms = new Map<string, Room>();
  const alive = new WeakSet<WebSocket>();

  function roomFor(matchId: string): Room {
    let room = rooms.get(matchId);
    if (room) return room;
    const created: Room = {
      fans: new Set(),
      cursor: 0,
      ready: Promise.resolve(),
      pumping: false,
      again: false,
    };
    created.ready = query<{ seq: number }>(
      "SELECT COALESCE(max(seq), 0)::int AS seq FROM balls WHERE match_id = $1",
      [matchId],
    ).then((rows) => {
      created.cursor = rows[0]!.seq;
    });
    rooms.set(matchId, created);
    return created;
  }

  /**
   * Sends every ball after the room's cursor to the room. Only one pump runs per
   * room at a time, so balls always leave in seq order, even if the "new ball"
   * notices arrive out of order.
   */
  async function pump(matchId: string): Promise<void> {
    const room = rooms.get(matchId);
    if (!room) return; // nobody is watching
    if (room.pumping) {
      room.again = true;
      return;
    }
    room.pumping = true;
    try {
      await room.ready;
      do {
        room.again = false;
        // Read once from the database, then send the same text to every fan.
        for (const ball of await ballsSince(matchId, room.cursor)) {
          const json = JSON.stringify(ball);
          for (const fan of room.fans) {
            if (fan.waiting) fan.waiting.push(ball);
            else send(fan, ball, json);
          }
          room.cursor = ball.seq;
        }
      } while (room.again);
    } catch (err) {
      // The cursor has not moved past anything unsent: the next ball retries.
      console.error(`[ws] ${matchId}: could not send balls`, err);
    } finally {
      room.pumping = false;
    }
  }

  async function join(socket: WebSocket, matchId: string, since: number | null): Promise<void> {
    const found = await query("SELECT 1 FROM matches WHERE id = $1", [matchId]);
    if (!found.length) return socket.close(4404, "Match not found");

    const room = roomFor(matchId);
    const fan: Fan = { socket, lastSent: since ?? 0, waiting: since === null ? null : [] };
    const leave = () => {
      room.fans.delete(fan);
      if (!room.fans.size && rooms.get(matchId) === room) rooms.delete(matchId);
    };
    // Join the room BEFORE reading the history, so a ball played in between is not lost.
    room.fans.add(fan);
    socket.once("close", leave);
    if (socket.readyState !== WebSocket.OPEN) return leave();

    try {
      await room.ready;
    } catch (err) {
      if (rooms.get(matchId) === room) rooms.delete(matchId);
      throw err;
    }
    if (since === null) return;

    for (const ball of await ballsSince(matchId, since)) send(fan, ball, JSON.stringify(ball));
    // Then whatever was played while we were reading (duplicates are skipped by send).
    for (const ball of fan.waiting!) send(fan, ball, JSON.stringify(ball));
    fan.waiting = null;
  }

  wss.on("connection", (socket: WebSocket, req: IncomingMessage) => {
    alive.add(socket);
    socket.on("pong", () => alive.add(socket));
    socket.on("error", () => socket.terminate());

    const params = new URL(req.url ?? "/", "http://localhost").searchParams;
    const matchId = params.get("matchId");
    const raw = params.get("since");
    if (!matchId) return socket.close(4400, "matchId is required");
    if (raw !== null && !/^\d{1,9}$/.test(raw)) {
      return socket.close(4400, "since must be a whole number, 0 or more");
    }

    join(socket, matchId, raw === null ? null : Number(raw)).catch((err) => {
      console.error(`[ws] ${matchId}: could not join`, err);
      socket.close(1011, "Server error, please reconnect");
    });
  });

  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if ((req.url ?? "").split("?")[0] !== "/ws") {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  };
  const onBall = (matchId: string) => void pump(matchId);

  // Chat goes to the same fans as the balls, as { "type": "chat", ... }.
  const onChat = (message: ChatMessage) => {
    const room = rooms.get(message.matchId);
    if (!room) return;
    const json = JSON.stringify(message);
    for (const { socket } of room.fans) {
      if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount <= MAX_BUFFERED_BYTES) socket.send(json);
    }
  };

  // A ball's commentary follows it, as { "type": "commentary", ... }.
  const onCommentary = (matchId: string, seq: number, text: string) => {
    const json = JSON.stringify({ type: "commentary", matchId, seq, text });
    for (const { socket } of rooms.get(matchId)?.fans ?? []) {
      if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount <= MAX_BUFFERED_BYTES) socket.send(json);
    }
  };
  feedEvents.on("commentary", onCommentary);

  server.on("upgrade", onUpgrade);
  feedEvents.on("ball", onBall);
  chatEvents.on("message", onChat);

  // The same three things, when another instance did them.
  remoteEvents.on("ball", onBall);
  remoteEvents.on("commentary", onCommentary);
  remoteEvents.on("message", onChat);

  // A phone that lost its network never says goodbye: ping, and drop the silent ones.
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!alive.has(socket)) {
        socket.terminate();
        continue;
      }
      alive.delete(socket);
      socket.ping();
    }
  }, heartbeatMs);
  heartbeat.unref();

  return {
    close() {
      clearInterval(heartbeat);
      feedEvents.off("ball", onBall);
      feedEvents.off("commentary", onCommentary);
      chatEvents.off("message", onChat);
      remoteEvents.off("ball", onBall);
      remoteEvents.off("commentary", onCommentary);
      remoteEvents.off("message", onChat);
      server.off("upgrade", onUpgrade);
      for (const socket of wss.clients) socket.terminate();
      rooms.clear();
      wss.close();
    },
  };
}
