import { useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import { useAuth } from "../auth";

export function Ask({ matchId, onLogin }: { matchId: string; onLogin: () => void }) {
  const { user, token } = useAuth();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setAnswer("");
    try {
      const res = await api<{ answer: string }>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
        method: "POST",
        body: { question: question.trim() },
        token,
      });
      setAnswer(res.answer);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card chat" aria-label="Ask the match">
      <h2>Ask the match</h2>
      {user ? (
        <form onSubmit={submit}>
          <input
            aria-label="Your question"
            placeholder="Who has scored the most runs?"
            maxLength={300}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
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
