import webpush from "web-push";
import { query } from "../db/pool.js";
import { toBall, type Ball, type BallRow } from "../feed/balls.js";
import { feedEvents } from "../feed/events.js";

/** Only real browser push services: the server calls this address, so it must not be anything else. */
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;
const MAX_PER_USER = 5;

export function isPushEndpoint(address: string): boolean {
  try {
    const url = new URL(address);
    return url.protocol === "https:" && !url.port && PUSH_HOSTS.test(url.hostname);
  } catch {
    return false;
  }
}

interface Keys {
  publicKey: string;
  privateKey: string;
}

/** The server's key pair, made on first use. */
export async function pushKeys(): Promise<Keys> {
  const fresh = webpush.generateVAPIDKeys();
  await query("INSERT INTO push_keys (public_key, private_key) VALUES ($1, $2) ON CONFLICT DO NOTHING", [
    fresh.publicKey,
    fresh.privateKey,
  ]);
  const [row] = await query<{ public_key: string; private_key: string }>("SELECT * FROM push_keys");
  return { publicKey: row!.public_key, privateKey: row!.private_key };
}

export interface Subscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export async function subscribe(matchId: string, userId: string, s: Subscription): Promise<void> {
  await query(
    `INSERT INTO push_subscriptions (endpoint, match_id, user_id, p256dh, auth) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (endpoint, match_id) DO UPDATE SET user_id = $3, p256dh = $4, auth = $5, created_at = now()`,
    [s.endpoint, matchId, userId, s.keys.p256dh, s.keys.auth],
  );
  // A fan keeps only the newest few devices.
  await query(
    `DELETE FROM push_subscriptions WHERE user_id = $1 AND (endpoint, match_id) NOT IN
       (SELECT endpoint, match_id FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2)`,
    [userId, MAX_PER_USER],
  );
}

export async function unsubscribe(matchId: string, userId: string, endpoint: string): Promise<void> {
  await query("DELETE FROM push_subscriptions WHERE match_id = $1 AND user_id = $2 AND endpoint = $3", [
    matchId,
    userId,
    endpoint,
  ]);
}

export function wicketMessage(ball: Ball) {
  const how = (ball.wicketKind ?? "wicket").replace(/_/g, " ");
  return {
    title: `WICKET! ${ball.battingTeam} ${ball.score.runs}/${ball.score.wickets}`,
    body: `${ball.dismissed ?? ball.striker} out (${how}) after ${ball.score.overs} overs. Bowler: ${ball.bowler}.`,
    // A newer wicket replaces the older alert instead of piling up.
    tag: `wicket-${ball.matchId}`,
    url: `/?match=${encodeURIComponent(ball.matchId)}`,
  };
}

export type Send = (s: Subscription, payload: string) => Promise<unknown>;

const sendPush: Send = async (s, payload) => {
  const { publicKey, privateKey } = await pushKeys();
  return webpush.sendNotification(s, payload, {
    vapidDetails: { subject: "https://github.com/Rabindra04/Krikbuzz-Live", publicKey, privateKey },
    TTL: 60, // an old wicket is not news
    timeout: 5000,
  });
};

/** Sends one wicket to everyone who asked. Dead subscriptions are removed. */
export async function notifyWicket(ball: Ball, send: Send = sendPush): Promise<void> {
  const rows = await query<{ endpoint: string; p256dh: string; auth: string }>(
    "SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE match_id = $1",
    [ball.matchId],
  );
  if (!rows.length) return;
  const payload = JSON.stringify(wicketMessage(ball));
  await Promise.all(
    rows.map(async (r) => {
      try {
        await send({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, payload);
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await query("DELETE FROM push_subscriptions WHERE endpoint = $1", [r.endpoint]);
        } else console.warn(`[push] not delivered: ${(err as Error).message}`);
      }
    }),
  );
}

/**
 * Watches for wickets. Only balls played by this server are heard here,
 * so two servers never send the same alert twice. Returns a stop function.
 */
export function startPush(): () => void {
  const onBall = (matchId: string, seq: number) => {
    void (async () => {
      const [row] = await query<BallRow>("SELECT * FROM balls WHERE match_id = $1 AND seq = $2 AND is_wicket", [
        matchId,
        seq,
      ]);
      if (row) await notifyWicket(toBall(row));
    })().catch((err) => console.error("[push] failed", err));
  };
  feedEvents.on("ball", onBall);
  return () => void feedEvents.off("ball", onBall);
}
