// The first line of moderation: instant, and still works when the AI cannot be reached.
// English and Hinglish abuse, and telling someone to harm themselves.
const WORDS = [
  "fuck", "motherfuck", "bitch", "bastard", "asshole", "cunt", "dickhead", "slut", "whore",
  "retard", "nigger", "nigga", "faggot", "chutiya", "chutiye", "madarchod", "maderchod",
  "behenchod", "bhenchod", "bhosdike", "bhosadike", "gandu", "harami", "kys", "kill yourself",
  "go die",
];

// Each letter may be repeated ("fuuuck"); only whole words match, so "Scunthorpe" is fine.
const PATTERN = new RegExp(
  `\\b(?:${WORDS.map((w) => [...w].map((c) => (c === " " ? "\\s+" : `${c}+`)).join("")).join("|")})(?:s|es|ed|er|ers|ing)?\\b`,
);

const LOOKALIKES: Record<string, string> = { "@": "a", "0": "o", "1": "i", "3": "e", $: "s", "5": "s" };

export function isObviousAbuse(text: string): boolean {
  const plain = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u200b-\u200f\ufeff]/g, "")
    .replace(/[@$0135]/g, (c) => LOOKALIKES[c]!)
    // "f u c k" or "f.u.c.k" -> "fuck"
    .replace(/\b(?:[a-z][\s.*_-]+){2,}[a-z]\b/g, (m) => m.replace(/[^a-z]/g, ""));
  return PATTERN.test(plain);
}
