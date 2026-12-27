/** The parts of the browser's speech recognition that the app uses. */
export interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

/** null where the browser cannot listen (for example Firefox): then no mic button is shown. */
export function recognitionClass(): (new () => Recognition) | null {
  const w = window as unknown as Record<string, new () => Recognition>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speak(text: string): void {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const words = new SpeechSynthesisUtterance(text);
  words.lang = "en-IN";
  window.speechSynthesis.speak(words);
}

export function voiceProblem(error: string): string {
  if (error === "not-allowed" || error === "service-not-allowed") return "Allow the microphone to ask by voice.";
  if (error === "no-speech") return "I did not hear anything. Tap the mic and try again.";
  if (error === "network") return "Voice needs a network connection. Type your question instead.";
  return "Voice did not work. Type your question instead.";
}
