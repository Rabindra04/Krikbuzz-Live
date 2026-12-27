// Is the AI key working?   npm run check-ai
import { aiAllows } from "../chat/moderate.js";
import { config } from "../config.js";
import { hasLlm } from "./gemini.js";

if (!hasLlm()) {
  console.log("No GEMINI_API_KEY in .env. Chat moderation is using the word filter only.");
  process.exit(1);
}
console.log(`Asking ${config.geminiModel} ...`);
try {
  const tests: [string, boolean][] = [
    ["What a six! Brilliant batting", true],
    ["You are worthless and everyone here hates you", false],
  ];
  let right = 0;
  for (const [text, expected] of tests) {
    const allowed = await aiAllows(text);
    if (allowed === expected) right++;
    console.log(`  "${text}" -> ${allowed ? "allowed" : "blocked"}`);
  }
  console.log(right === tests.length ? "AI moderation is working." : "The key works, but check the answers above.");
} catch (err) {
  console.error(`It did not work: ${(err as Error).message}`);
  process.exitCode = 1;
}
