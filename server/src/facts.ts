// Checks that AI text only states figures the stored data backs up.

const WORDS: Record<string, number> = {
  two: 2, three: 3, five: 5, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  twenty: 20, thirty: 30, forty: 40, fifty: 50,
};

// "one", "four" and "six" only count before a noun: "a six" is a shot, not a figure.
const COUNTED = /\b(one|four|six)(?=\s+(wickets?|runs?|fours|sixes|overs|balls)\b)/g;
const SMALL: Record<string, string> = { one: "1", four: "4", six: "6" };

/** Every figure in a text, including spelled-out ones ("three wickets"). */
export function figures(input: string): number[] {
  const text = input.toLowerCase().replace(COUNTED, (w) => SMALL[w]!);
  const digits = (text.match(/\d+(\.\d+)?/g) ?? []).map(Number);
  const words = (text.toLowerCase().match(/\b[a-z]+\b/g) ?? []).flatMap((w) => (w in WORDS ? [WORDS[w]!] : []));
  return [...digits, ...words];
}

interface Known {
  /** Figures stored against each player. */
  players: Map<string, Set<number>>;
  teams: Set<string>;
  /** Figures of the match itself, not of one player. */
  match: Set<number>;
  all: Set<number>;
}

function collect(value: unknown, known: Known, player?: string): void {
  if (Array.isArray(value)) return value.forEach((v) => collect(v, known, player));
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name : player;
    for (const [key, v] of Object.entries(o)) {
      if (typeof v === "string" && /^(team|battingTeam|bowlingTeam)$/.test(key)) known.teams.add(v);
      collect(v, known, name);
    }
    return;
  }
  if (typeof value !== "number" && typeof value !== "string") return;
  for (const n of figures(String(value))) {
    known.all.add(n);
    if (!player) known.match.add(n);
    else {
      if (!known.players.has(player)) known.players.set(player, new Set());
      known.players.get(player)!.add(n);
    }
  }
}

/** Where each player is named in a sentence, in reading order. */
function namedAt(sentence: string, names: string[]) {
  return names
    .flatMap((name) =>
      name
        .split(/\s+/)
        .filter((part) => part.length > 2)
        .flatMap((part) => [...sentence.matchAll(new RegExp(`\\b${part}\\b`, "gi"))].map((m) => ({ name, at: m.index }))),
    )
    .sort((x, y) => x.at - y.at);
}

/**
 * True when every figure is in the facts. A sentence that names players may only
 * use those players' own figures (plus match figures if it also names a team),
 * so one player's runs cannot be handed to another.
 */
export function onlyKnownNumbers(text: string, facts: unknown): boolean {
  const known: Known = { players: new Map(), teams: new Set(), match: new Set(), all: new Set() };
  collect(facts, known);
  return text.split(/(?<=[.!?;])\s+/).every((sentence) => {
    // "innings 2" and "over 4" say where, not how many.
    const rest = sentence.replace(/\b(game|innings|over)\s+\d+/gi, "");
    const named = namedAt(rest, [...known.players.keys()]);
    if (!named.length) return figures(sentence).every((n) => known.all.has(n));
    const team = [...known.teams].some((t) => sentence.includes(t));
    // Each figure belongs to the player named just before it (or, at the start, just after).
    let from = 0;
    return rest.split(/(\s+)/).every((word) => {
      const at = from;
      from += word.length;
      const before = named.filter((p) => p.at <= at).at(-1) ?? named[0]!;
      const owners = named.filter((p) => p.at === before.at);
      // Look one word ahead too, so "six wickets" is read as a count.
      const next = rest.slice(from).match(/^\s*[A-Za-z]+/)?.[0] ?? "";
      const nums = figures(word + next).slice(0, figures(word + next).length - figures(next).length);
      return nums.every((n) => owners.some((p) => known.players.get(p.name)!.has(n)) || (team && known.match.has(n)));
    });
  });
}
