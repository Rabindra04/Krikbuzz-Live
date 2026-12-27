import { EventEmitter } from "node:events";
import { Redis } from "ioredis";
import { describe, expect, it } from "vitest";
import { startBridge } from "../src/bus/bridge.js";
import { config } from "../src/config.js";
import { feedEvents } from "../src/feed/events.js";

describe("Redis bridge (needs npm run db:up)", () => {
  it("carries a ball in from another instance and not back from itself", async () => {
    const mine = new EventEmitter();
    const a = startBridge(config.redisUrl, mine as never);
    await a.ready;
    let echoed = 0;
    const mineGot = new Promise<number>((resolve) =>
      mine.on("ball", (matchId, seq) => {
        if (matchId !== "bridge-test") return;
        echoed++;
        resolve(seq);
      }),
    );
    // A second instance in the same process would also hear feedEvents, so send as "another server".
    const other = new Redis(config.redisUrl);
    await other.publish("krikbuzz:events", JSON.stringify({ origin: "other", name: "ball", args: ["bridge-test", 7] }));
    expect(await mineGot).toBe(7);
    feedEvents.emit("ball", "bridge-test", 8); // our own ball
    await new Promise((r) => setTimeout(r, 200));
    expect(echoed).toBe(1);
    a.stop();
    other.disconnect();
  });
});
