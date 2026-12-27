import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import { useAuth } from "../auth";
import { recognitionClass, speak, voiceProblem, type Recognition } from "../voice";

export function Ask({ matchId, onLogin }: { matchId: string; onLogin: () => void }) {
  const { user, token } = useAuth();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const mic = useRef<Recognition | null>(null);
  const Voice = recognitionClass();

  useEffect(() => () => mic.current?.abort(), []);

  /** `aloud`: a question that was spoken gets a spoken answer. */
  async function ask(text: string, aloud: boolean) {
    setBusy(true);
    setError("");
    setAnswer("");
    try {
      const res = await api<{ answer: string }>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
        method: "POST",
        body: { question: text },
        token,
      });
      setAnswer(res.answer);
      if (aloud) speak(res.answer);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void ask(question.trim(), false);
  }

  function listen() {
    if (listening) return mic.current?.abort();
    if (!Voice) return;
    const recognition = new Voice();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    recognition.onresult = (e) => {
      const heard = (e.results[0]?.[0]?.transcript ?? "").trim().slice(0, 300);
      if (!heard) return;
      setQuestion(heard);
      void ask(heard, true);
    };
    recognition.onerror = (e) => {
      if (e.error !== "aborted") setError(voiceProblem(e.error));
    };
    recognition.onend = () => setListening(false);
    mic.current = recognition;
    setError("");
    setListening(true);
    recognition.start();
  }

  return (
    <section className="card chat" aria-label="Ask the match">
      <h2>Ask the match</h2>
      {user ? (
        <form onSubmit={submit}>
          <input
            aria-label="Your question"
            placeholder={listening ? "Listening…" : "Who top scored?"}
            maxLength={300}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          {Voice && (
            <button
              type="button"
              className={listening ? "icon mic listening" : "icon mic"}
              aria-label="Ask by voice"
              aria-pressed={listening}
              disabled={busy}
              onClick={listen}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5 11a7 7 0 0 0 14 0M12 18v3"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          )}
          <button type="submit" className="primary" disabled={busy || !question.trim()}>
            {busy ? "Thinking…" : "Ask"}
          </button>
        </form>
      ) : (
        <button type="button" className="ghost" onClick={onLogin}>
          Log in to ask
        </button>
      )}
      <p aria-live="polite">{answer}</p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
