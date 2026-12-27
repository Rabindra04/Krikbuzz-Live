import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { Redis } from "ioredis";
import { chatEvents } from "../chat/events.js";
import type { ChatMessage } from "../chat/messages.js";
import { feedEvents } from "../feed/events.js";

interface Events {
  ball: [matchId: string, seq: number];
  commentary: [matchId: string, seq: number, text: string];
  message: [message: ChatMessage];
}

/** What OTHER server instances did. Only the WebSocket hub listens here. */
export const remoteEvents = new EventEmitter<Events>();

const CHANNEL = "krikbuzz:events";

/**
 * Publishes this instance's balls, commentary and chat to Redis, and replays the
 * other instances' on `remote`. If Redis is down, each instance still serves its
 * own fans; missed balls are read from the database with the next one.
 */
export function startBridge(url: string, remote: EventEmitter<Events> = remoteEvents) {
  const origin = randomUUID();
  const pub = new Redis(url, { enableOfflineQueue: false });
  const sub = new Redis(url);
  let warned = false;
  const onError = (err: Error) => {
    if (!warned) console.warn(`[redis] not reachable: ${err.message}`);
    warned = true;
  };
  pub.on("error", onError);
  sub.on("error", onError);
  pub.on("ready", () => (warned = false));

  const publish = (name: keyof Events, args: unknown[]) => {
    pub.publish(CHANNEL, JSON.stringify({ origin, name, args })).catch(onError);
  };
  const onBall = (...args: Events["ball"]) => publish("ball", args);
  const onCommentary = (...args: Events["commentary"]) => publish("commentary", args);
  const onChat = (...args: Events["message"]) => publish("message", args);
  feedEvents.on("ball", onBall);
  feedEvents.on("commentary", onCommentary);
  chatEvents.on("message", onChat);

  sub.on("message", (_channel, raw) => {
    try {
      const event = JSON.parse(raw);
      if (event.origin === origin) return;
      (remote as EventEmitter).emit(event.name, ...event.args);
    } catch (err) {
      console.warn("[redis] ignored a bad message", err);
    }
  });
  const ready = Promise.all([
    sub.subscribe(CHANNEL),
    new Promise<void>((resolve) => pub.once("ready", () => resolve())),
  ]).then(() => {});
  ready.catch(onError);

  return {
    ready,
    stop() {
      feedEvents.off("ball", onBall);
      feedEvents.off("commentary", onCommentary);
      chatEvents.off("message", onChat);
      pub.disconnect();
      sub.disconnect();
    },
  };
}
