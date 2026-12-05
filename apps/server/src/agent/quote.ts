export interface Range {
  start: number;
  /** Exclusive. */
  end: number;
}

/** Typographic variants a model tends to flatten when it copies a quote. */
const EQUIVALENTS: Record<string, string> = {
  "‘": "'",
  "’": "'",
  "‚": "'",
  "“": '"',
  "”": '"',
  "„": '"',
  "«": '"',
  "»": '"',
  "‐": "-",
  "‑": "-",
  "‒": "-",
  "–": "-",
  "—": "-",
  "…": "...",
};

/**
 * Folds whitespace runs to one space and typographic variants to ASCII.
 * `offsets[i]` is the index in the original text of the character that
 * produced `text[i]`; a final entry holds the original length.
 */
function fold(input: string): { text: string; offsets: number[] } {
  let text = "";
  const offsets: number[] = [];
  let pendingSpace = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!;
    if (/\s/.test(char)) {
      pendingSpace = text.length > 0;
      continue;
    }
    if (pendingSpace) {
      text += " ";
      offsets.push(index - 1);
      pendingSpace = false;
    }
    for (const out of EQUIVALENTS[char] ?? char) {
      text += out;
      offsets.push(index);
    }
  }
  offsets.push(input.length);
  return { text, offsets };
}

/**
 * Finds where a quote sits in a snapshot text. An exact match is preferred;
 * failing that, a match that ignores whitespace layout and typographic
 * variants. The quote must be unambiguous: if it occurs more than once the
 * result is `"ambiguous"`, and the caller asks for a longer quote.
 *
 * The range always points into the snapshot as recorded, so the retained
 * passage is `snapshot.slice(start, end)` whatever the model typed.
 */
export function locateQuote(snapshot: string, quote: string): Range | "ambiguous" | undefined {
  const exact = snapshot.indexOf(quote);
  if (exact >= 0 && quote.length > 0) {
    if (snapshot.indexOf(quote, exact + 1) >= 0) return "ambiguous";
    return { start: exact, end: exact + quote.length };
  }

  const haystack = fold(snapshot);
  const needle = fold(quote).text;
  if (needle.length === 0) return undefined;
  const found = haystack.text.indexOf(needle);
  if (found < 0) return undefined;
  if (haystack.text.indexOf(needle, found + 1) >= 0) return "ambiguous";

  const start = haystack.offsets[found]!;
  const last = haystack.offsets[found + needle.length - 1]!;
  return { start, end: last + 1 };
}
