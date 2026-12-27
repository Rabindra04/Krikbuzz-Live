import { useEffect, useState } from "react";
import { api, ApiError } from "../api";
import { useAuth } from "../auth";

export const pushSupported = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** The server's key arrives as base64url text; the browser wants bytes. */
export function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const base64 = (key + "=".repeat((4 - (key.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

const flag = (matchId: string) => `krikbuzz.alerts.${matchId}`;
const remembered = (matchId: string, userId: string) => {
  try {
    return localStorage.getItem(flag(matchId)) === userId;
  } catch {
    return false;
  }
};
const remember = (matchId: string, userId: string | null) => {
  try {
    if (userId) localStorage.setItem(flag(matchId), userId);
    else localStorage.removeItem(flag(matchId));
  } catch {
    // ignore
  }
};

/** Turns wicket push notifications on and off for this phone. */
export function WicketAlerts({ matchId, onLogin }: { matchId: string; onLogin: () => void }) {
  const { user, token } = useAuth();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = `/api/matches/${encodeURIComponent(matchId)}/push`;

  useEffect(() => {
    setOn(!!user && pushSupported() && Notification.permission === "granted" && remembered(matchId, user.id));
  }, [matchId, user]);

  if (!pushSupported()) return null;

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      // Asked straight after the tap: some browsers refuse it later.
      if (!on && (await Notification.requestPermission()) !== "granted") {
        setError("Notifications are blocked. Allow them for this site in your browser settings.");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (on) {
        // The browser keeps one subscription for the whole site, so only this match is switched off.
        if (subscription) await api(path, { method: "DELETE", token, body: { endpoint: subscription.endpoint } });
      } else {
        if (!subscription) {
          const { key } = await api<{ key: string }>("/api/push/key");
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: keyBytes(key),
          });
        }
        await api(path, { method: "POST", token, body: subscription.toJSON() });
      }
      remember(matchId, on ? null : user!.id);
      setOn(!on);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not change alerts on this browser.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card alerts" aria-label="Wicket alerts">
      <div>
        <h2>Wicket alerts</h2>
        <p>{on ? "On. You will be told about every wicket." : "Get a notification when a wicket falls."}</p>
      </div>
      {user ? (
        <button type="button" className={on ? "ghost" : "primary"} disabled={busy} onClick={toggle}>
          {busy ? "Working…" : on ? "Turn off" : "Turn on"}
        </button>
      ) : (
        <button type="button" className="ghost" onClick={onLogin}>
          Log in for alerts
        </button>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
