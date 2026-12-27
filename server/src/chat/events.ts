import { EventEmitter } from "node:events";
import type { ChatMessage } from "./messages.js";

/** "A chat message was stored." The WebSocket hub sends it on. (Step 11 carries it over Redis.) */
export const chatEvents = new EventEmitter<{ message: [message: ChatMessage] }>();
