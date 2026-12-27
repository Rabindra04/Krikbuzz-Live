import { useId, useState, type FormEvent } from "react";
import { ApiError } from "../api";
import { useAuth } from "../auth";

type Mode = "login" | "signup";

/** Log in or sign up. Calls onDone once the fan is logged in. */
export function AuthForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const auth = useAuth();
  const id = useId();
  const [mode, setMode] = useState<Mode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function switchTo(next: Mode) {
    setMode(next);
    setError(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    // The same rules as the server, so the fan hears about them without a round trip.
    if (mode === "signup" && !name.trim()) return setError("Enter your name");
    if (!email.trim()) return setError("Enter your email address");
    if (mode === "signup" && password.length < 6) return setError("Password must be at least 6 characters");
    if (!password) return setError("Enter your password");

    setBusy(true);
    setError(null);
    try {
      if (mode === "signup") await auth.signup({ name: name.trim(), email: email.trim(), password });
      else await auth.login({ email: email.trim(), password });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card auth" aria-labelledby={`${id}-title`}>
      <h1 id={`${id}-title`}>{mode === "login" ? "Log in" : "Create your account"}</h1>
      <p className="muted">Join in for predictions and fan chat. The live score is open to everyone.</p>

      <div className="switch" role="group" aria-label="Log in or sign up">
        <button type="button" aria-pressed={mode === "login"} onClick={() => switchTo("login")}>
          Log in
        </button>
        <button type="button" aria-pressed={mode === "signup"} onClick={() => switchTo("signup")}>
          Sign up
        </button>
      </div>

      <form onSubmit={submit} noValidate>
        {mode === "signup" && (
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={50} />
          </label>
        )}
        <label>
          Email
          <input
            type="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            autoCapitalize="none"
            maxLength={254}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            maxLength={200}
          />
        </label>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <button type="submit" className="primary" disabled={busy}>
          {busy ? "Please wait…" : mode === "login" ? "Log in" : "Sign up"}
        </button>
        <button type="button" className="ghost" onClick={onCancel}>
          Back to the match
        </button>
      </form>
    </section>
  );
}
