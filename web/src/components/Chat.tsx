import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, getChat, sendChat } from "../api";
import { useAuth } from "../auth";
import type { ChatListener } from "../live/useLiveMatch";
import type { ChatMessage } from "../types";

interface Props {
  matchId: string;
  /** True while the live connection is up. */
  live: boolean;
  onChat: (listener: ChatListener) => () => void;
  onLogin: () => void;
}

const KEEP = 100;

/** Joins two lists: no message twice, oldest first. */
function merge(a: ChatMessage[], b: ChatMessage[]): ChatMessage[] {
  const byId = new Map([...a, ...b].map((m) => [m.id, m]));
  return [...byId.values()].sort((x, y) => x.id - y.id).slice(-KEEP);
}

export function Chat({ matchId, live, onChat, onLogin }: Props) {
  const { user, token } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState("");
  const log = useRef<HTMLDivElement>(null);
  /** Follow new messages, unless the fan has scrolled up to read. */
  const atBottom = useRef(true);

  const add = useCallback((more: ChatMessage[]) => setMessages((now) => merge(now ?? [], more)), []);

  useEffect(() => onChat((message) => add([message])), [onChat, add]);

  // Loaded on opening, and again each time the line comes back, to fill the gap.
  useEffect(() => {
    const abort = new AbortController();
    getChat(matchId, abort.signal)
      .then((list) => {
        add(list);
        setFailed(false);
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      });
    return () => abort.abort();
  }, [matchId, live, add]);

  useEffect(() => {
    const box = log.current;
    if (box && atBottom.current) box.scrollTop = box.scrollHeight;
  }, [messages]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!token || !text.trim() || sending) return;
    setSending(true);
    setProblem("");
    try {
      const message = await sendChat(matchId, token, text);
      atBottom.current = true;
      add([message]);
      setText("");
    } catch (err) {
      // The text stays in the box, so it can be fixed or sent again.
      setProblem(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="card chat" aria-label="Fan chat">
      <h2>Fan chat</h2>
      <div
        className="log"
        role="log"
        aria-label="Chat history"
        tabIndex={0}
        ref={log}
        onScroll={(e) => {
          const box = e.currentTarget;
          atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
        }}
      >
        {messages?.length ? (
          messages.map((m) => (
            <p key={m.id} className={m.userId === user?.id ? "mine" : undefined}>
              <strong>{m.name}</strong>
              {m.text}
            </p>
          ))
        ) : (
          <p className="muted">
            {messages ? "No messages yet. Say something." : failed ? "The chat did not load." : "Loading…"}
          </p>
        )}
      </div>
      {user ? (
        <form onSubmit={(e) => void submit(e)}>
          <input
            aria-label="Message"
            placeholder="Cheer your team"
            maxLength={500}
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className="primary" disabled={sending || !text.trim()}>
            Send
          </button>
        </form>
      ) : (
        <button type="button" className="ghost" onClick={onLogin}>
          Log in to chat
        </button>
      )}
      {problem && (
        <p className="form-error" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
