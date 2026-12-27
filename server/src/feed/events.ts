import { EventEmitter } from "node:events";

/**
 * "A new ball was stored." Sent after the database has saved it.
 * The WebSocket hub listens to this. (Step 11 also carries it over Redis, so
 * a second server hears about balls played by the first one.)
 */
export const feedEvents = new EventEmitter<{ ball: [matchId: string, seq: number];
  commentary: [matchId: string, seq: number, text: string];
}>();
