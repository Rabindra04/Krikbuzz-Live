import type { Ball, ChatMessage } from "../types";

export type ConnectionStatus = "connecting" | "live" | "reconnecting" | "failed";

export interface LiveSocketOptions {
  /** Builds the address. Called on every (re)connect with the last seq seen. */
  url: (since: number) => string;
  /** The seq of the newest ball the app already has. */
  getSince: () => number;
  onBall: (ball: Ball) => void;
  onChat?: (message: ChatMessage) => void;
  onCommentary?: (seq: number, text: string) => void;
  onStatus: (status: ConnectionStatus) => void;
  /** First wait before a reconnect; doubles each time up to maxDelayMs. */
  minDelayMs?: number;
  maxDelayMs?: number;
  /** No message for this long = the line is probably dead: reconnect. 0 switches it off. */
  staleMs?: number;
  /** For tests. */
  WebSocketImpl?: typeof WebSocket;
  random?: () => number;
}

/** The server closes with these when asking again cannot help (bad input, unknown match). */
const FATAL_CLOSE_CODES = new Set([4400, 4404]);

function isBall(value: unknown): value is Ball {
  const b = value as Partial<Ball> | null;
  return !!b && typeof b === "object" && b.type === "ball" && Number.isInteger(b.seq);
}

function isChat(value: unknown): value is ChatMessage {
  const c = value as Partial<ChatMessage> | null;
  return !!c && typeof c === "object" && c.type === "chat" && Number.isInteger(c.id);
}

/**
 * Keeps one WebSocket to the hub alive. Whenever the line drops it reconnects
 * with `since=<last seq>`, so the hub first sends every missed ball in order
 * and then the live ones.
 */
export class LiveSocket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private running = false;
  private failed = false;
  private wasLive = false;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private staleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: LiveSocketOptions) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.failed = false;
    this.open();
  }

  stop(): void {
    this.running = false;
    clearTimeout(this.retryTimer);
    this.drop();
  }

  /** Skip the wait, for example when the phone says the network is back. */
  reconnectNow(): void {
    if (!this.running || this.failed) return;
    if (this.ws && this.ws.readyState === 1) return; // already open
    clearTimeout(this.retryTimer);
    this.drop();
    this.attempt = 0;
    this.open();
  }

  private open(): void {
    if (!this.running) return;
    this.options.onStatus(this.wasLive ? "reconnecting" : "connecting");
    const Impl = this.options.WebSocketImpl ?? WebSocket;
    let ws: WebSocket;
    try {
      ws = new Impl(this.options.url(this.options.getSince()));
    } catch {
      this.retryLater();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (ws !== this.ws) return;
      this.attempt = 0;
      this.wasLive = true;
      this.options.onStatus("live");
      this.watchForSilence();
    };
    ws.onmessage = (event) => {
      if (ws !== this.ws) return;
      this.watchForSilence();
      let data: unknown;
      try {
        data = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (isBall(data)) this.options.onBall(data);
      else if (isChat(data)) this.options.onChat?.(data);
      else {
        const c = data as { type?: unknown; seq?: unknown; text?: unknown } | null;
        if (c?.type === "commentary" && typeof c.seq === "number" && typeof c.text === "string") {
          this.options.onCommentary?.(c.seq, c.text);
        }
      }
    };
    ws.onclose = (event) => {
      if (ws !== this.ws) return;
      this.ws = null;
      clearTimeout(this.staleTimer);
      if (FATAL_CLOSE_CODES.has(event.code)) {
        this.failed = true;
        this.options.onStatus("failed");
        return;
      }
      this.retryLater();
    };
    ws.onerror = () => {
      // A close event always follows; the reconnect happens there.
    };
  }

  private drop(): void {
    clearTimeout(this.staleTimer);
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    try {
      ws.close();
    } catch {
      // already closed
    }
  }

  private retryLater(): void {
    if (!this.running) return;
    this.options.onStatus("reconnecting");
    const { minDelayMs = 500, maxDelayMs = 10_000, random = Math.random } = this.options;
    const full = Math.min(maxDelayMs, minDelayMs * 2 ** this.attempt);
    this.attempt += 1;
    // A little randomness so thousands of phones do not all come back in the same instant.
    this.retryTimer = setTimeout(() => this.open(), full * (0.5 + random() / 2));
  }

  private watchForSilence(): void {
    clearTimeout(this.staleTimer);
    const { staleMs = 20_000 } = this.options;
    if (!staleMs) return;
    this.staleTimer = setTimeout(() => {
      this.drop();
      this.open();
    }, staleMs);
  }
}
