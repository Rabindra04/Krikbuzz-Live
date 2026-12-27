import { useEffect, useRef, useState } from "react";
import { AuthProvider, useAuth } from "./auth";
import { AuthForm } from "./components/AuthForm";
import { MatchCentre } from "./components/MatchCentre";
import { useTheme } from "./theme";

/** The always-live match. Another one can be opened with ?match=<id>. */
function matchIdFromAddress(): string {
  return new URLSearchParams(window.location.search).get("match") || "demo";
}

function Shell() {
  const auth = useAuth();
  const [view, setView] = useState<"match" | "auth">("match");
  const [matchId] = useState(matchIdFromAddress);
  const [theme, toggleTheme] = useTheme();
  const otherLook = theme === "dark" ? "light" : "dark";

  // Moving between screens takes keyboard and screen-reader users to the new one.
  const main = useRef<HTMLElement>(null);
  const shown = useRef(view);
  useEffect(() => {
    if (shown.current !== view) main.current?.focus();
    shown.current = view;
  }, [view]);

  return (
    <>
      <a className="skip" href="#main">
        Skip to the match
      </a>
      <header className="topbar">
        <p className="brand">
          <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
            <circle cx="16" cy="16" r="13" fill="currentColor" />
            <path
              d="M8 6.5c5 5.2 5 13.8 0 19M24 6.5c-5 5.2-5 13.8 0 19"
              fill="none"
              stroke="#fff"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeDasharray="2 2.4"
            />
          </svg>
          Krikbuzz
        </p>
        <div className="actions">
          <button
            type="button"
            className="icon"
            onClick={toggleTheme}
            aria-label={`Switch to ${otherLook} look`}
            title={`Switch to ${otherLook} look`}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {theme === "dark" ? (
                <path
                  d="M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7 1.4-1.4M4.9 19.1l1.4-1.4m0-11.4L4.9 4.9m14.2 14.2-1.4-1.4M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              ) : (
                <path
                  d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              )}
            </svg>
          </button>
        {auth.checking ? null : auth.user ? (
          <div className="who">
            <span className="avatar" aria-hidden="true">
              {auth.user.name.trim().charAt(0).toUpperCase()}
            </span>
            <span className="name">{auth.user.name}</span>
            <button type="button" className="ghost" onClick={auth.logout}>
              Log out
            </button>
          </div>
        ) : view === "match" ? (
          <button type="button" className="ghost" onClick={() => setView("auth")}>
            Log in
          </button>
        ) : null}
        </div>
      </header>
      <main id="main" tabIndex={-1} ref={main}>
        {view === "auth" && !auth.user ? (
          <AuthForm onDone={() => setView("match")} onCancel={() => setView("match")} />
        ) : (
          <MatchCentre matchId={matchId} onLogin={() => setView("auth")} />
        )}
      </main>
    </>
  );
}

export function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
