import { config } from "../config.js";

export const hasLlm = () => config.geminiApiKey !== "";

interface Request {
  /** What the model is for. Kept apart from the user's text. */
  system: string;
  prompt: string;
  /** Ask for a JSON answer. */
  json?: boolean;
  timeoutMs?: number;
}

/** One question to Gemini. Throws if there is no key, or the call fails or is too slow. */
export async function askGemini({ system, prompt, json, timeoutMs = 10_000 }: Request): Promise<string> {
  if (!hasLlm()) throw new Error("GEMINI_API_KEY is not set");
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.geminiModel)}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": config.geminiApiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        ...(json ? { generationConfig: { responseMimeType: "application/json" } } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    },
  );
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
    promptFeedback?: { blockReason?: string };
    candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  };
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${data.error?.message ?? res.statusText}`);
  const candidate = data.candidates?.[0];
  // Google's own safety filter refused the text.
  if (data.promptFeedback?.blockReason || candidate?.finishReason === "SAFETY") throw new UnsafeText();
  const text = (candidate?.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("")
    .trim();
  if (!text) throw new Error("Gemini gave an empty answer");
  return text;
}

export class UnsafeText extends Error {
  constructor() {
    super("Refused by the safety filter");
  }
}
